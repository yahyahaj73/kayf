/** Browser: download the decrypted file with its original name. */
export async function openFile(uri: string, _mime: string, name: string) {
  const a = document.createElement('a');
  a.href = uri;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
