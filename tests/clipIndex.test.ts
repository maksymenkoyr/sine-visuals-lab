import { describe, expect, it } from "vitest";
import { indexFirst } from "../src/render/clipIndex.ts";

const u32 = (n: number): number[] => [24, 16, 8, 0].map((by) => (n >>> by) & 255);
const box = (type: string, ...inside: number[][]): number[] => {
  const bytes = inside.flat();
  return [...u32(bytes.length + 8), ...[...type].map((c) => c.charCodeAt(0)), ...bytes];
};
const places = (type: "stco" | "co64", at: number[]): number[] => box(type, u32(0), u32(at.length), at.flatMap((n) => (type === "stco" ? u32(n) : [...u32(0), ...u32(n)])));
const track = (list: number[]): number[] => box("trak", box("tkhd", [1, 2, 3, 4]), box("mdia", box("minf", box("stbl", box("stsd", [9]), list))));

const start = box("ftyp", [1, 1, 1, 1]);
const film = box("mdat", Array.from({ length: 200 }, (_, i) => i));
/** Where a picture is in a file that begins with `start` and then the film. */
const inFilm = (picture: number): number => start.length + 8 + picture;
const index = (at: (picture: number) => number): number[] => box("moov", box("mvhd", [5]), track(places("stco", [0, 60, 120].map(at))), track(places("co64", [30, 90].map(at))));

const fileOf = (...parts: number[][]): Blob => new Blob([new Uint8Array(parts.flat())], { type: "video/mp4" });
const bytesOf = async (file: Blob): Promise<number[]> => [...new Uint8Array(await file.arrayBuffer())];

describe("a clip's index", () => {
  it("goes in front of the pictures, and still finds every one of them", async () => {
    const last = index(inFilm);
    const moved = await indexFirst(fileOf(start, film, last, box("free", [7])));
    expect(moved.type).toBe("video/mp4");
    expect(await bytesOf(moved)).toEqual([...start, ...index((picture) => inFilm(picture) + last.length), ...film, ...box("free", [7])]);
  });

  it("leaves a file alone that has it in front, has none, or is broken", async () => {
    const first = fileOf(start, index((picture) => inFilm(picture)), film);
    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8, 9])]);
    const cut = fileOf(start, film, index(inFilm).slice(0, 90));
    const nothing = new Blob([]);
    for (const file of [first, webm, cut, nothing]) expect(await indexFirst(file)).toBe(file);
  });

  it("reads a film whose length is after its name", async () => {
    const long = [...u32(1), ...film.slice(4, 8), ...u32(0), ...u32(film.length + 8), ...film.slice(8)];
    const last = index((picture) => inFilm(picture) + 8);
    const moved = await indexFirst(fileOf(start, long, last));
    expect(await bytesOf(moved)).toEqual([...start, ...index((picture) => inFilm(picture) + 8 + last.length), ...long]);
  });
});
