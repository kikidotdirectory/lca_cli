type ThumbnailBase = {
	sku: string;
	url: string;
	fileName: string;
	alt: string;
};

export type Thumbnail = ThumbnailBase & {
	gid: undefined;
};

export type UploadedThumbnail = ThumbnailBase & {
	gid: string;
};
