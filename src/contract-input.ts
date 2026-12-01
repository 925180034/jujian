import type { ContractInput } from './contract-model.ts';

export function pasteContract(text: string, scope: 'excerpt' | 'full' = 'excerpt'): ContractInput {
  const paragraphs = text.split(/\r\n|[\r\n\u2029]/).filter(line => line.trim().length > 0);
  return {
    source: 'paste',
    scope,
    segments: paragraphs.map((paragraph, index) => ({ id: 'paragraph-' + (index + 1), text: paragraph })),
  };
}
