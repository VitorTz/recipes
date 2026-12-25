/** Client-side image compression and direct Cloudflare R2 presigned PUT upload. */

import { api } from "./api";
import type { RecipePhoto } from "./types";

const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;

/** Resize and compress a photo captured on mobile or picked from gallery before uploading to R2. */
async function compressImage(file: File): Promise<{ blob: Blob; contentType: string }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
      element.src = bitmapUrl;
    });

    let { naturalWidth: width, naturalHeight: height } = img;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      if (width >= height) {
        height = Math.round((height * MAX_DIMENSION) / width);
        width = MAX_DIMENSION;
      } else {
        width = Math.round((width * MAX_DIMENSION) / height);
        height = MAX_DIMENSION;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Contexto gráfico indisponível para redimensionar a imagem.");
    }
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer WebP when supported by the browser; fallback to JPEG.
    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", JPEG_QUALITY)
    );
    if (webpBlob && webpBlob.type === "image/webp") {
      return { blob: webpBlob, contentType: "image/webp" };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
    );
    if (!jpegBlob) {
      throw new Error("Falha ao comprimir a imagem.");
    }
    return { blob: jpegBlob, contentType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/** Upload one image directly to Cloudflare R2 and register its metadata in NeonDB. */
export async function uploadRecipePhoto(
  recipeId: number,
  file: File,
  caption = ""
): Promise<RecipePhoto> {
  const { blob, contentType } = await compressImage(file);
  const presigned = await api.presignPhoto(recipeId, contentType);

  const putResponse = await fetch(presigned.upload_url, {
    method: "PUT",
    headers: {
      "Content-Type": presigned.content_type,
    },
    body: blob,
  });

  if (!putResponse.ok) {
    throw new Error(
      `Falha no upload direto para o Cloudflare R2 (HTTP ${putResponse.status}). Verifique o CORS do bucket.`
    );
  }

  return api.confirmPhoto(recipeId, {
    r2_key: presigned.r2_key,
    caption,
    is_cover: false,
  });
}
