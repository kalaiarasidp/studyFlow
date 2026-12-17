import { useCallback, useEffect, useRef, useState } from 'react';

// Key the result by the stable loader. A late response from a previous filter,
// account, or socket refresh must never replace the newest response.
export function useResource(load, fallback) {
  const [result, setResult] = useState(null);
  const active = useRef(null);
  const refetch = useCallback(async () => {
    const state = active.current;
    if (!state || state.load !== load) return;
    const sequence = ++state.sequence;
    try {
      const data = await load();
      if (state === active.current && sequence === state.sequence) {
        setResult({ load, data, error: '' });
      }
      return data;
    } catch (err) {
      if (state === active.current && sequence === state.sequence) {
        setResult((prev) => ({
          load,
          data: prev?.load === load ? prev.data : null,
          error: err.response?.data?.message || fallback,
        }));
      }
    }
  }, [load, fallback]);

  useEffect(() => {
    if (!load) return;
    active.current = { load, sequence: 0 };
    refetch();
    return () => { active.current = null; };
  }, [load, refetch]);

  const current = result?.load === load ? result : null;
  return { data: current?.data ?? null, loading: Boolean(load && !current), error: current?.error ?? '', refetch };
}
