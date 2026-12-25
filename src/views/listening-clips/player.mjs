// The two players behind one interface: a drawn clip in a video element, and a
// cut of a YouTube video in YouTube's embedded player. The latter is driven through
// the player's postMessage protocol (what YouTube's iframe_api script wraps),
// so the view loads no script from YouTube. The view's manifest allows the
// youtube-nocookie.com frame (`embeds: [youtube]`).
//
// The player reports its time a few times a second. To stop close to the end
// of the cut, each report sets a timer for the time that remains.

const ORIGIN = 'https://www.youtube-nocookie.com';
/** How long the player may take to answer, or to start playing, before it counts as unreachable. */
const TIMEOUT = 12000;

/** YouTube's player states. */
const PLAYING = 1;
const PAUSED = 2;

/**
 * @typedef {{ video: string, start: number, end: number }} Cut
 * @typedef {'ready' | 'playing' | 'ended' | 'blocked' | 'unavailable' | 'unreachable'} PlayerEvent
 *   blocked: the browser wants a tap before it plays sound
 * @typedef {{
 *   readonly ready: boolean, play(): void, pause(): void, resume(): void, destroy(): void,
 * }} Player play starts over from the beginning; resume goes on after a pause
 */

/**
 * A drawn clip from the dataset.
 * @param {HTMLElement} host @param {string} url @param {(event: PlayerEvent) => void} onEvent
 * @returns {Player}
 */
export function createVideoPlayer(host, url, onEvent) {
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.disablePictureInPicture = true;
  let closed = false;
  /** @param {PlayerEvent} event */
  const tell = event => { if (!closed) onEvent(event); };
  const start = () => {
    tell('playing');
    // A pause or a new clip also rejects the promise, with an AbortError.
    video.play().catch(error => { if (error.name === 'NotAllowedError') tell('blocked'); });
  };
  video.addEventListener('loadeddata', () => tell('ready'), { once: true });
  video.addEventListener('ended', () => tell('ended'));
  video.addEventListener('error', () => tell('unavailable'));
  video.src = url;
  host.replaceChildren(video);
  return {
    get ready() { return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA; },
    play() {
      video.currentTime = 0;
      start();
    },
    pause() { video.pause(); },
    resume: start,
    destroy() {
      closed = true;
      video.pause();
      video.remove();
    },
  };
}

/**
 * The player for one video, created in `host`. `onEvent` hears when it is
 * ready, when the cut starts to play and ends, and when the video cannot be played
 * (unavailable: removed, private or not embeddable; unreachable: no answer,
 * as when offline).
 * @param {HTMLElement} host @param {Cut & { title: string }} cut @param {(event: PlayerEvent, detail?: unknown) => void} onEvent
 * @returns {Player}
 */
export function createYouTubePlayer(host, cut, onEvent) {
  const frame = document.createElement('iframe');
  frame.title = cut.title;
  frame.allow = 'autoplay; encrypted-media';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  const params = new URLSearchParams({
    enablejsapi: '1', controls: '0', disablekb: '1', fs: '0', rel: '0', playsinline: '1',
    iv_load_policy: '3', start: String(Math.floor(cut.start)),
  });
  frame.src = `${ORIGIN}/embed/${encodeURIComponent(cut.video)}?${params}`;
  host.replaceChildren(frame);

  let ready = false;
  let state = -1;
  let time = cut.start;
  let playing = false;
  // Reports from before the seek still carry the old time.
  let seeked = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let stopTimer;
  /** Runs from the wish to play until YouTube does. @type {ReturnType<typeof setTimeout> | undefined} */
  let startTimer;
  const start = () => {
    clearTimeout(startTimer);
    startTimer = setTimeout(() => finish('unreachable'), TIMEOUT);
    send('playVideo');
  };
  let stoppedAt = 0;
  let closed = false;

  /** @param {string} func @param {unknown[]} [args] */
  const send = (func, args = []) => frame.contentWindow?.postMessage(
    JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), ORIGIN);
  const listen = setInterval(() => frame.contentWindow?.postMessage(
    JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), ORIGIN), 250);
  const giveUp = setTimeout(() => { if (!ready) finish('unreachable'); }, TIMEOUT);

  /** @param {PlayerEvent} event @param {unknown} [detail] */
  function finish(event, detail) {
    if (closed) return;
    close();
    onEvent(event, detail);
  }

  function stop() {
    clearTimeout(stopTimer);
    stopTimer = undefined;
    if (!playing) return;
    playing = false;
    stoppedAt = time;
    send('pauseVideo');
    onEvent('ended');
  }

  /** @param {MessageEvent} message */
  function receive({ source, origin, data }) {
    if (source !== frame.contentWindow || origin !== ORIGIN) return;
    /** @type {{ event?: string, info?: any }} */
    let message;
    try {
      message = typeof data === 'string' ? JSON.parse(data) : data;
    } catch {
      return;
    }
    if (!ready && (message.event === 'onReady' || message.event === 'initialDelivery')) {
      ready = true;
      clearInterval(listen);
      clearTimeout(giveUp);
      send('pauseVideo');
      onEvent('ready');
    }
    if (message.event === 'onError') {
      finish('unavailable', message.info);
      return;
    }
    const info = message.event === 'infoDelivery' ? message.info : undefined;
    if (message.event === 'onStateChange') state = message.info;
    if (typeof info?.playerState === 'number') state = info.playerState;
    if (typeof info?.currentTime === 'number') {
      time = info.currentTime;
      if (playing && time >= cut.start - 0.5 && time < cut.end - 0.05) seeked = true;
      // After the pause, the first report says where the cut really ended.
      if (!playing && stoppedAt && state === PAUSED) {
        console.debug('[listening-clips] stopped', (time - cut.end).toFixed(2), 's after the cut');
        stoppedAt = 0;
      }
    }
    if (playing && state === PLAYING && startTimer !== undefined) {
      clearTimeout(startTimer);
      startTimer = undefined;
      onEvent('playing');
    }
    if (!playing || !seeked || state !== PLAYING) return;
    clearTimeout(stopTimer);
    const left = cut.end - time;
    if (left <= 0.02) stop();
    else stopTimer = setTimeout(stop, left * 1000);
  }
  addEventListener('message', receive);

  function close() {
    closed = true;
    clearInterval(listen);
    clearTimeout(giveUp);
    clearTimeout(stopTimer);
    clearTimeout(startTimer);
    removeEventListener('message', receive);
  }

  return {
    get ready() { return ready; },
    /** Plays the cut from its start. */
    play() {
      if (!ready || closed) return;
      playing = true;
      seeked = false;
      stoppedAt = 0;
      send('unMute');
      send('seekTo', [cut.start, true]);
      start();
    },
    pause() {
      if (!playing) return;
      playing = false;
      clearTimeout(stopTimer);
      clearTimeout(startTimer);
      startTimer = undefined;
      send('pauseVideo');
    },
    resume() {
      if (!ready || closed) return;
      playing = true;
      start();
    },
    /** Stops and removes the player. */
    destroy() {
      close();
      frame.remove();
    },
  };
}
