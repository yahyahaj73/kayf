export const siteUrl = () => window.location.origin;

export async function pictureUri(bytes: Uint8Array, _name: string): Promise<string> {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' }));
}

/** The browser saves the picture. */
export async function sharePicture(uri: string, name: string) {
  const a = document.createElement('a');
  a.href = uri;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function shareText(text: string) {
  if (navigator.share) await navigator.share({ text });
  else await navigator.clipboard.writeText(text);
}
