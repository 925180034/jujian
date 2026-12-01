import { useEffect, useState } from 'react';

export function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

export function OriginalContract({ file, name }: { file: Blob; name: string }) {
  const url = useObjectUrl(file);
  return url ? <a className="text-button" href={url} download={name}>下载原件 · {name}</a> : null;
}
