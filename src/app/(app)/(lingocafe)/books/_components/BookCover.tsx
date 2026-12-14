"use client";

import { useState } from "react";
import Image from "next/image";

import type { ReaderBook } from "@/app/(app)/(lingocafe)/books/_components/book-types";
import legacyCoverHashes from "@/lib/lingocafe/legacy-cover-hashes.json";

const coverWidths = [240, 480, 720];
const legacyCovers: Partial<Record<string, { hash: string; width: number }>> = legacyCoverHashes;

const getVariants = (src: string) => {
  const asset = /^(https?:\/\/[^/]+)(\/[^?#]+)$/.exec(src);
  if (!asset) return null;
  const [, origin, key] = asset;
  const shared = /^\/books\/([a-f0-9]{64})\.(?:png|jpe?g|webp|avif|gif|svg)$/.exec(key);
  const cover = shared ? { hash: shared[1], width: 720 } : legacyCovers[key];
  if (!cover) return null;
  const stem = `${origin}/books/${cover.hash}`;
  const srcSet = (format: string) => {
    const candidates = new Map<number, string>();
    for (const width of coverWidths) {
      const actualWidth = Math.min(cover.width, width);
      if (!candidates.has(actualWidth)) {
        candidates.set(actualWidth, `${stem}-${width}.${format} ${actualWidth}w`);
      }
    }
    return [...candidates.values()].join(", ");
  };
  return { src: `${stem}-240.webp`, webp: srcSet("webp"), avif: srcSet("avif") };
};

type BookCoverProps = {
  book: Pick<ReaderBook, "title" | "cover" | "coverFallback">;
  className?: string;
  imageClassName?: string;
  sizes?: string;
};

export const BookCover = ({
  book,
  className = "w-full min-w-0 max-w-full sm:w-44 sm:max-w-44 sm:shrink-0 lg:w-40 xl:w-44",
  imageClassName = "object-contain",
  sizes = "(min-width: 1280px) 176px, (min-width: 1024px) 160px, (min-width: 640px) 176px, 100vw",
}: BookCoverProps) => {
  const original = book.cover || book.coverFallback;
  const [failedVariant, setFailedVariant] = useState<string>();
  const [failedOriginal, setFailedOriginal] = useState<string>();
  const src = failedOriginal === original ? book.coverFallback : original;
  const variant = src === original && failedVariant !== original ? getVariants(src) : null;

  return (
    <div
      className={`relative aspect-[2/3] overflow-hidden rounded-md border bg-muted ${className}`}
    >
      {variant ? (
        <picture>
          <source type="image/avif" srcSet={variant.avif} sizes={sizes} />
          {/* eslint-disable-next-line @next/next/no-img-element -- renditions are encoded at publication */}
          <img
            src={variant.src}
            srcSet={variant.webp}
            sizes={sizes}
            alt={`${book.title} cover`}
            className={`absolute inset-0 size-full ${imageClassName}`}
            loading="lazy"
            decoding="async"
            onError={() => setFailedVariant(original)}
          />
        </picture>
      ) : (
        <Image
          src={src}
          alt={`${book.title} cover`}
          fill
          unoptimized
          sizes={sizes}
          className={imageClassName}
          onError={() => {
            if (src !== book.coverFallback) {
              setFailedOriginal(original);
            }
          }}
        />
      )}
    </div>
  );
};
