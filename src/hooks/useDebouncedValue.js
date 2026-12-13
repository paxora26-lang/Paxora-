import { useEffect, useState } from 'react';

// Returns a debounced copy of `value` that only updates after `delay` ms
// of no changes. Use for search inputs so filtering/querying doesn't run
// on every keystroke.
//
//   const [q, setQ] = useState('');
//   const debouncedQ = useDebouncedValue(q, 350);
//   useEffect(() => { fetch(debouncedQ); }, [debouncedQ]);
//
export function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export default useDebouncedValue;