"use strict";
// Published HTML contains the critical assets. The source tree also works
// without bundling when served by a local development server.
const embedded = window.files || {};
function bytes64(text) {
  const raw = atob(text),
    buf = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf;
}
async function requestBytes(name, signal) {
  const local = name.split("/").pop();
  if (embedded[local]) {
    const bytes = bytes64(embedded[local]);
    return /\.(bin|dat|json|mask)$/.test(local)
      ? fflate.gunzipSync(bytes)
      : bytes;
  }
  if (window.offlineCopy) throw Error("离线版尚未读取完毕");
  let error;
  for (let i = 0; i < 2; i++) {
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    if (signal && signal.aborted) throw Error("cancelled");
    const abort = () => controller && controller.abort();
    if (signal) signal.addEventListener("abort", abort);
    let timeout;
    try {
      const task = async () => {
        const r = await fetch(
          name + (i ? "?retry=" + Date.now() : ""),
          controller ? { signal: controller.signal } : {},
        );
        if (!r.ok) throw Error(String(r.status));
        const bytes = new Uint8Array(await r.arrayBuffer());
        if (local.endsWith(".mask")) return fflate.gunzipSync(bytes);
        return bytes;
      };
      return await Promise.race([
        task(),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => {
              if (controller) controller.abort();
              reject(Error("timeout"));
            },
            i ? 15000 : 8500,
          );
        }),
      ]);
    } catch (e) {
      error = e;
    } finally {
      clearTimeout(timeout);
      if (signal) signal.removeEventListener("abort", abort);
    }
  }
  throw error;
}
async function readJSON(name) {
  return JSON.parse(new TextDecoder().decode(await requestBytes(name)));
}
function imageFromBytes(bytes, file) {
  return new Promise((resolve, reject) => {
    const image = new Image(),
      url = URL.createObjectURL(
        new Blob([bytes], {
          type: file.endsWith(".png") ? "image/png" : "image/webp",
        }),
      );
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Error(file));
    };
    image.src = url;
  });
}
function lastMatch(list, test) {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) return i;
  return -1;
}
