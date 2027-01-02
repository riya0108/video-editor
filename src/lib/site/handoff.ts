import { SITE } from "./public-pages";

/** The editor's address to send from a phone to a computer, carrying the campaign so the visit there is counted with it. */
export const laptopLink = (campaign: string | null) => `${SITE}/tools/video/video-editor?c=${campaign ?? "sent-from-phone"}`;
