/**
 * An MP4 or MOV has an index that says where in the file each of its pictures
 * is. A phone writes it last, once it has filmed them all. Firefox plays such a
 * file off the disk but not out of memory, where a kept clip comes from
 * (userPhotos.ts): the screen stays black. So a clip is kept with its index in
 * front. The pictures stay as they are, only later in the file.
 */

/** The file as it was when there is nothing to move, or it isn't one of these. */
export async function indexFirst(file: Blob): Promise<Blob> {
  try {
    const boxes = await outerBoxes(file);
    const index = boxes.find((box) => box.type === "moov");
    const pictures = boxes.find((box) => box.type === "mdat");
    if (!index || !pictures || index.at < pictures.at) return file;
    const bytes = new DataView(await file.slice(index.at, index.end).arrayBuffer());
    movePlaces(bytes, 0, bytes.byteLength, (place) => (place >= pictures.at && place < index.at ? place + bytes.byteLength : place));
    return new Blob([file.slice(0, pictures.at), bytes, file.slice(pictures.at, index.at), file.slice(index.end)], { type: file.type });
  } catch {
    return file; // sizes that lead out of the file
  }
}

/** A box is its length in four bytes, its name in four, and what is in it; a long one has its length after the name. */
const HEAD = 8;
const LONG_HEAD = 16;
const nameAt = (bytes: DataView, at: number): string => String.fromCharCode(...[0, 1, 2, 3].map((i) => bytes.getUint8(at + i)));

async function outerBoxes(file: Blob): Promise<{ type: string; at: number; end: number }[]> {
  const boxes = [];
  for (let at = 0; at + HEAD <= file.size; ) {
    const head = new DataView(await file.slice(at, at + LONG_HEAD).arrayBuffer());
    const says = head.getUint32(0);
    // 1: the length is after the name. 0: up to the end of the file.
    const size = says === 1 ? Number(head.getBigUint64(HEAD)) : says || file.size - at;
    if (size < HEAD) return [];
    boxes.push({ type: nameAt(head, 4), at, end: at + size });
    at += size;
  }
  return boxes;
}

/** The boxes on the way to the two that list places: `stco`, and `co64` in a file too long for four bytes. */
const ON_THE_WAY = new Set(["moov", "trak", "mdia", "minf", "stbl"]);

function movePlaces(index: DataView, from: number, to: number, moved: (place: number) => number): void {
  for (let at = from; at + HEAD <= to; ) {
    const size = index.getUint32(at);
    const type = nameAt(index, at + 4);
    if (size < HEAD) return;
    if (ON_THE_WAY.has(type)) movePlaces(index, at + HEAD, at + size, moved);
    else if (type === "stco" || type === "co64") {
      const count = index.getUint32(at + 12);
      for (let i = 0; i < count; i++) {
        if (type === "stco") index.setUint32(at + 16 + i * 4, moved(index.getUint32(at + 16 + i * 4)));
        else index.setBigUint64(at + 16 + i * 8, BigInt(moved(Number(index.getBigUint64(at + 16 + i * 8)))));
      }
    }
    at += size;
  }
}
