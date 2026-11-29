const hashes = new WeakMap<Blob, Promise<string>>(); // 不変Blobのハッシュ結果だけを弱参照する

////////////////////
// ファイル名・MIMEではなく元バイナリをSHA-256で識別する。素材の取込や編集へ依存しない。
export function imageHash(image: Blob): Promise<string> {
    let result = hashes.get(image);
    if (!result) {
        result = image.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256",bytes))
            .then((digest) => [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2,"0")).join(""));
        hashes.set(image,result);
    }
    return result;
}
