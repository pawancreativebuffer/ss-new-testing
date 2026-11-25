"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * An action that runs once, however many times it is asked to.
 *
 * People press a button again when nothing has visibly happened yet, and on a
 * slow connection nothing visibly happens for a second or two — so a save gets
 * pressed four times and the school gets four students. Disabling the button on
 * a state flag is not enough on its own: the flag only takes effect on the next
 * render, and a second press can land before that. The guard here is a ref,
 * which is true the instant the first press is handled.
 *
 * Returns the wrapped handler and whether it is still running, so the control
 * can also *look* unavailable — the ref stops the double press, the flag
 * explains to the person why their press did nothing.
 *
 * The run is over when the promise settles, success or failure. A failed save
 * has to be allowed to be tried again.
 */
export function useOnce<A extends unknown[]>(
  action: (...args: A) => unknown,
): [run: (...args: A) => void, isRunning: boolean] {
  const [isRunning, setIsRunning] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /* The handler is read through a ref so a new one on every render does not
     make `run` a new function each time — a changing callback is how a button
     loses its guard in a memoised child. Written in an effect rather than
     during the render, which React forbids. */
  const held = useRef(action);
  useEffect(() => {
    held.current = action;
  });

  const run = useCallback((...args: A) => {
    if (busy.current) return;
    busy.current = true;
    setIsRunning(true);

    const done = () => {
      busy.current = false;
      /* A panel that closed on success is already gone; setting state on it
         would be shouting after somebody who has left the room. */
      if (alive.current) setIsRunning(false);
    };

    try {
      const result = held.current(...args);
      if (result instanceof Promise) void result.finally(done);
      else done();
    } catch (err) {
      done();
      throw err;
    }
  }, []);

  return [run, isRunning];
}
