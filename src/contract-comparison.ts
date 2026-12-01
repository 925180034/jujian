import type { ContractVersion, Quote } from './contract-model.ts';

export interface ParagraphChange { before?: Quote; after?: Quote }
type CharacterChange = ['same' | 'add' | 'remove', string];
type Match = [number, number];

// Compute the longest common subsequence for small windows. For larger windows,
// retain ordered exact matches without building a quadratic matrix on the phone.
function matchingPositions(left: string[], right: string[], budget: number): Match[] {
  const matches: Match[] = [];
  let start = 0, leftEnd = left.length, rightEnd = right.length;
  while (start < leftEnd && start < rightEnd && left[start] === right[start]) {
    matches.push([start, start]);
    start++;
  }
  while (start < leftEnd && start < rightEnd && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }
  const height = leftEnd - start, width = rightEnd - start;
  if (height && width && (height + 1) * (width + 1) <= budget) {
    const stride = width + 1;
    const lengths = new Uint32Array((height + 1) * stride);
    for (let i = height - 1; i >= 0; i--) {
      for (let j = width - 1; j >= 0; j--) {
        const k = i * stride + j;
        lengths[k] = left[start + i] === right[start + j] ? 1 + lengths[k + stride + 1] : Math.max(lengths[k + stride], lengths[k + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < height && j < width) {
      const k = i * stride + j;
      if (left[start + i] === right[start + j]) {
        matches.push([start + i, start + j]);
        i++;
        j++;
      } else if (lengths[k + stride] >= lengths[k + 1]) i++;
      else j++;
    }
  } else if (width && height) {
    const occurrences = new Map<string, { positions: number[]; cursor: number }>();
    for (let j = start; j < rightEnd; j++) {
      const entry = occurrences.get(right[j]);
      if (entry) entry.positions.push(j);
      else occurrences.set(right[j], { positions: [j], cursor: 0 });
    }
    let lastMatch = start - 1;
    for (let i = start; i < leftEnd; i++) {
      const entry = occurrences.get(left[i]);
      if (!entry) continue;
      while (entry.positions[entry.cursor] <= lastMatch) entry.cursor++;
      const next = entry.positions[entry.cursor];
      if (next !== undefined) {
        matches.push([i, next]);
        lastMatch = next;
      }
    }
  }
  for (let i = leftEnd, j = rightEnd; i < left.length; i++, j++) matches.push([i, j]);
  return matches;
}

function paragraphs(version: ContractVersion) {
  const rows: Quote[] = [];
  for (const segment of version.segments) {
    for (const line of segment.text.matchAll(/[^\r\n\u2029]+/g)) {
      if (line[0].trim()) rows.push({ versionId: version.id, segmentId: segment.id, start: line.index!, end: line.index! + line[0].length, text: line[0] });
    }
  }
  return rows;
}

export function compareVersions(before: ContractVersion, after: ContractVersion): ParagraphChange[] {
  if (before.houseId !== after.houseId || before.id === after.id || before.number >= after.number) {
    throw new Error('请选择同一房屋的两个不同合同版本，按先后顺序对比。');
  }
  const left = paragraphs(before), right = paragraphs(after);
  const matches = matchingPositions(left.map(q => q.text), right.map(q => q.text), 160_000);
  const changes: ParagraphChange[] = [];
  let oldIndex = 0, newIndex = 0;
  matches.push([left.length, right.length]);
  for (const [oldMatch, newMatch] of matches) {
    while (oldIndex < oldMatch || newIndex < newMatch) {
      changes.push({
        before: oldIndex < oldMatch ? left[oldIndex++] : undefined,
        after: newIndex < newMatch ? right[newIndex++] : undefined,
      });
    }
    oldIndex = oldMatch + 1;
    newIndex = newMatch + 1;
  }
  return changes;
}

export function compareCharacters(before: string, after: string): CharacterChange[] {
  const result: CharacterChange[] = [];
  function append(kind: CharacterChange[0], text: string) {
    if (!text) return;
    const previous = result.at(-1);
    if (previous?.[0] === kind) previous[1] += text;
    else result.push([kind, text]);
  }
  // Trim the common ends before allocating per-character data, preserving surrogate pairs.
  let start = 0, leftEnd = before.length, rightEnd = after.length;
  while (start < leftEnd && start < rightEnd && before[start] === after[start]) start++;
  if (start && /[\uD800-\uDBFF]/.test(before[start - 1])) start--;
  while (start < leftEnd && start < rightEnd && before[leftEnd - 1] === after[rightEnd - 1]) {
    leftEnd--;
    rightEnd--;
  }
  if (leftEnd < before.length && /[\uDC00-\uDFFF]/.test(before[leftEnd])) {
    leftEnd++;
    rightEnd++;
  }
  append('same', before.slice(0, start));
  const oldText = before.slice(start, leftEnd), newText = after.slice(start, rightEnd);
  if ((oldText.length + 1) * (newText.length + 1) <= 40_000 && oldText && newText) {
    const left = Array.from(oldText), right = Array.from(newText);
    let i = 0, j = 0;
    for (const [li, rj] of matchingPositions(left, right, 40_000)) {
      append('remove', left.slice(i, li).join(''));
      append('add', right.slice(j, rj).join(''));
      append('same', left[li]);
      i = li + 1; j = rj + 1;
    }
    append('remove', left.slice(i).join(''));
    append('add', right.slice(j).join(''));
  } else {
    append('remove', oldText);
    append('add', newText);
  }
  append('same', before.slice(leftEnd));
  return result;
}
