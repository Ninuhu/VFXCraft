////////////////////
// 完成した成果物のみをダウンロードし、一時URLは所有するタイマーで解放する。
export function downloadArtifact(file: Blob, name: string): void {
    const url = URL.createObjectURL(file), anchor = document.createElement("a");
    anchor.href = url; anchor.download = name; document.body.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url),1000); }
}
