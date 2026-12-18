"""Download the PSDs in a Dropbox folder and convert them to JPGs in a local folder.

Usage:
    uv run dropbox_build.py /Art/PSDs -o out --state state.json --manifest manifest.json

Needs DROPBOX_APP_KEY and DROPBOX_REFRESH_TOKEN in the environment (see dropbox_auth.py).
The Dropbox folder argument can be left out if DROPBOX_PSD_FOLDER is set.
The folder is searched recursively, and only PSDs whose first word looks like a SKU
("H-BU-01", or "JC-LM-15a" for an alternate) are used. PSDs are grouped by the first word of their filename ("H-BU-01 Empire.psd" -> "H-BU-01");
only the most recently modified PSD per word is converted, and its JPGs are written as
`<word>.jpg` (watermarked) and `<word>_thumb.jpg`. A word whose PSD hasn't changed since
the last run (per --state) and whose JPGs still exist is skipped.

--manifest gets a JSON list of the words whose JPGs are in the output folder after the run.
Files that fail to convert are reported on stderr and left out of the manifest.
"""

import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from typing import cast

import dropbox  # pyright: ignore[reportMissingTypeStubs]
from dropbox.files import (  # pyright: ignore[reportMissingTypeStubs]
    FileMetadata,
    ListFolderResult,
    Metadata,
)

from main import convert_psd_to_jpg


def connect() -> dropbox.Dropbox:
    app_key = os.environ.get("DROPBOX_APP_KEY")
    refresh_token = os.environ.get("DROPBOX_REFRESH_TOKEN")
    if not app_key or not refresh_token:
        sys.exit("Set DROPBOX_APP_KEY and DROPBOX_REFRESH_TOKEN (run dropbox_auth.py to get the token).")
    return dropbox.Dropbox(app_key=app_key, oauth2_refresh_token=refresh_token)


# "H-BU-49", "JC-LM-102", or an alternate sketch with a letter suffix like "JC-LM-15a"
SKU_PATTERN = re.compile(r"^[A-Za-z]+-[A-Za-z]+-\d+[A-Za-z]?$")


def is_sku_named(filename: str) -> bool:
    return SKU_PATTERN.match(first_word(filename)) is not None


def list_psds(dbx: dropbox.Dropbox, folder: str) -> list[FileMetadata]:
    """Every SKU-named PSD in `folder` and its subfolders."""
    # The SDK is untyped and basedpyright infers these calls return None, hence the
    # cast through `object` to the result type the Dropbox docs specify.
    res = cast(ListFolderResult, cast(object, dbx.files_list_folder(folder, recursive=True)))  # pyright: ignore[reportUnknownMemberType]
    entries = cast(list[Metadata], res.entries)
    while cast(bool, res.has_more):
        res = cast(ListFolderResult, cast(object, dbx.files_list_folder_continue(res.cursor)))  # pyright: ignore[reportUnknownMemberType]
        entries += cast(list[Metadata], res.entries)
    return [
        e for e in entries
        if isinstance(e, FileMetadata)
        and cast(str, e.name).lower().endswith(".psd")
        and is_sku_named(cast(str, e.name))
    ]


def first_word(filename: str) -> str:
    """`"empire final v2.psd"` -> `"empire"`. Falls back to the whole stem if it's blank."""
    stem = Path(filename).stem
    words = stem.split()
    return words[0] if words else stem


def dedupe_by_first_word(psds: list[FileMetadata]) -> dict[str, FileMetadata]:
    """Keep one PSD per first word (case-insensitive): the most recently modified one."""
    chosen: dict[str, FileMetadata] = {}
    for psd in psds:
        key = first_word(cast(str, psd.name)).casefold()
        current = chosen.get(key)
        if current is None or cast(datetime, psd.server_modified) > cast(datetime, current.server_modified):
            chosen[key] = psd
    return chosen


def load_state(path: Path) -> dict[str, str]:
    try:
        return cast(dict[str, str], json.loads(path.read_text()))
    except FileNotFoundError:
        return {}


def save_state(path: Path, state: dict[str, str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    _ = path.write_text(json.dumps(state, indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    _ = parser.add_argument(
        "src",
        nargs="?",
        default=os.environ.get("DROPBOX_PSD_FOLDER"),
        help="Dropbox folder with PSDs, e.g. /Art/PSDs (default: $DROPBOX_PSD_FOLDER)",
    )
    _ = parser.add_argument("-o", "--out-dir", type=Path, required=True, help="local folder to write JPGs to")
    _ = parser.add_argument("--state", type=Path, required=True, help="JSON file recording converted PSDs")
    _ = parser.add_argument("--manifest", type=Path, required=True, help="JSON file to write built words to")
    _ = parser.add_argument("--force", action="store_true", help="reconvert even unchanged PSDs")
    args = parser.parse_args()
    if not args.src:
        parser.error("give the Dropbox folder or set DROPBOX_PSD_FOLDER")
    src, force = cast(str, args.src), cast(bool, args.force)
    out_dir, state_path, manifest_path = cast(Path, args.out_dir), cast(Path, args.state), cast(Path, args.manifest)

    dbx = connect()
    state = load_state(state_path)
    psds = list_psds(dbx, src)
    chosen = dedupe_by_first_word(psds)
    print(f"found {len(psds)} PSD(s) in {src}, {len(chosen)} unique by first word")
    chosen_ids = {cast(str, p.id) for p in chosen.values()}
    for psd in psds:
        if cast(str, psd.id) not in chosen_ids:
            print(f"  ignore   {cast(str, psd.path_display)} (older duplicate)")

    built: list[str] = []
    failed: list[str] = []
    with tempfile.TemporaryDirectory() as tmp:
        for key, psd in chosen.items():
            path = cast(str, psd.path_display)
            content_hash = cast(str, psd.content_hash)
            sku = first_word(cast(str, psd.name))
            outputs_exist = (out_dir / f"{sku}.jpg").is_file() and (out_dir / f"{sku}_thumb.jpg").is_file()
            if not force and state.get(key) == content_hash and outputs_exist:
                print(f"  skip     {path} (unchanged)")
                built.append(sku)
                continue

            print(f"  convert  {path}")

            # Save under the first word so the JPGs are named `<word>.jpg` / `<word>_thumb.jpg`.
            local_psd = Path(tmp) / f"{sku}.psd"
            try:
                dbx.files_download_to_file(str(local_psd), cast(str, psd.path_lower))  # pyright: ignore[reportUnknownMemberType]
                _ = convert_psd_to_jpg(local_psd, out_dir)
            except Exception as exc:  # noqa: BLE001  # keep going so one bad file doesn't stop the batch
                print(f"    FAILED: {exc}", file=sys.stderr)
                failed.append(path)
                continue
            finally:
                local_psd.unlink(missing_ok=True)  # PSDs are large; don't let them pile up

            built.append(sku)
            state[key] = content_hash
            save_state(state_path, state)

    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    _ = manifest_path.write_text(json.dumps(built))
    if failed:
        print(f"{len(failed)} file(s) failed: {', '.join(failed)}", file=sys.stderr)


if __name__ == "__main__":
    main()
