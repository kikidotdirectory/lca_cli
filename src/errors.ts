// no saved token, or the token was rejected (401 / invalid_grant); fix with `lca login`
export class NotLoggedInError extends Error {}

// the spreadsheet id doesn't exist (404)
export class SpreadsheetNotFoundError extends Error {}

// the logged-in account can't read the spreadsheet (403)
export class NoAccessError extends Error {}

// user confirmed the sheet picker without choosing any sheets
export class NoSheetsSelectedError extends Error {}

// no row with all required column headers was found near the top of a sheet
export class HeaderNotFoundError extends Error {}

// sheet data didn't match the expected shape
export class ParseError extends Error {}
