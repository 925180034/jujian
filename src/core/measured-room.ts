// Integer millimetres keep contact at a shared edge distinct from an overlap.
export interface MeasuredPiece {
  id: string;
  name: string;
  kind: '家具' | '预留区';
  widthMm: number;
  depthMm: number;
  leftMm: number;
  topMm: number;
  rotated: boolean;
}
export interface MeasuredRoom {
  id: string;
  name: string;
  widthMm: number;
  depthMm: number;
  pieces: MeasuredPiece[];
  revision: number;
}
export type RoomInput = Omit<MeasuredRoom, 'revision'>;
const dimension = (value: unknown, min: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= 1_000_000;
const name = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 60;
const id = (value: unknown) => typeof value === 'string' && !!value.trim() && value.length <= 120;
function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && Object.prototype.toString.call(value) === '[object Object]' && Object.keys(value).every(key => keys.includes(key));
}
const pieceKeys = ['id', 'name', 'kind', 'widthMm', 'depthMm', 'leftMm', 'topMm', 'rotated'] as const;
export function validMeasuredPiece(value: unknown): value is MeasuredPiece {
  return fields(value, [...pieceKeys]) && id(value.id) && name(value.name) && (value.kind === '家具' || value.kind === '预留区') &&
    dimension(value.widthMm, 1) && dimension(value.depthMm, 1) && dimension(value.leftMm, 0) && dimension(value.topMm, 0) && typeof value.rotated === 'boolean';
}
export function validRoomInput(value: unknown): value is RoomInput {
  return fields(value, ['id','name','widthMm','depthMm','pieces']) && id(value.id) && name(value.name) &&
    dimension(value.widthMm, 1) && dimension(value.depthMm, 1) && Array.isArray(value.pieces) && value.pieces.length <= 80 &&
    value.pieces.every(validMeasuredPiece) && new Set(value.pieces.map(p => p.id)).size === value.pieces.length;
}
export function validMeasuredRooms(value: unknown): value is MeasuredRoom[] {
  return Array.isArray(value) && value.length <= 100 && value.every(row => {
    if (!row || !Number.isSafeInteger(row.revision) || row.revision < 1) return false;
    const { revision, ...input } = row;
    return validRoomInput(input);
  }) && new Set(value.map(r => r.id)).size === value.length;
}
export function sameMeasuredRoom(a: RoomInput, b: RoomInput) {
  return a.id === b.id && a.name === b.name && a.widthMm === b.widthMm && a.depthMm === b.depthMm &&
    a.pieces.length === b.pieces.length && a.pieces.every((p, i) => pieceKeys.every(key => p[key] === b.pieces[i][key]));
}
export function roomFit(room: RoomInput) {
  const placed = room.pieces.map(piece => {
    const width = piece.rotated ? piece.depthMm : piece.widthMm;
    const depth = piece.rotated ? piece.widthMm : piece.depthMm;
    return { piece, width, depth, right: piece.leftMm + width, bottom: piece.topMm + depth };
  });
  return placed.map(box => {
    const { piece } = box;
    const rightGap = room.widthMm - box.right;
    const bottomGap = room.depthMm - box.bottom;
    const overlaps = placed.filter(other => other !== box && (piece.kind === '家具' || other.piece.kind === '家具') &&
      piece.leftMm < other.right && other.piece.leftMm < box.right && piece.topMm < other.bottom && other.piece.topMm < box.bottom)
      .map(other => other.piece);
    return { ...box, rightGap, bottomGap, overlaps, fits: rightGap >= 0 && bottomGap >= 0 && !overlaps.length };
  });
}
