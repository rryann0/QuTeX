// Whether the window is narrower than `width`, kept up to date as it is resized.

import { useEffect, useState } from 'react';

export function useNarrow(width: number): boolean {
  const [narrow, setNarrow] = useState(() => innerWidth < width);
  useEffect(() => {
    const check = () => setNarrow(innerWidth < width);
    addEventListener('resize', check);
    return () => removeEventListener('resize', check);
  }, [width]);
  return narrow;
}
