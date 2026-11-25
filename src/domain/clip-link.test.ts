import { describe, expect, it } from 'vitest';
import { clipPlay } from './clip-link';

describe('clipPlay (0.304)', () => {
  it('YouTube-Links werden eingebettet', () => {
    expect(clipPlay('https://youtu.be/dQw4w9WgXcQ')).toEqual({ kind: 'embed', src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0' });
    expect(clipPlay('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42').src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=42');
    expect(clipPlay('https://youtube.com/shorts/abcdefghijk').kind).toBe('embed');
  });
  it('Vimeo wird eingebettet', () => {
    expect(clipPlay('https://vimeo.com/123456')).toEqual({ kind: 'embed', src: 'https://player.vimeo.com/video/123456' });
  });
  it('Videodatei spielt direkt, Rest öffnet im Tab', () => {
    expect(clipPlay('https://example.com/a/clip.mp4').kind).toBe('video');
    expect(clipPlay('https://example.com/produkt').kind).toBe('link');
    expect(clipPlay('kein link').kind).toBe('link');
  });
});
