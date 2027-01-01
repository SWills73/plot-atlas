// Original centerline glyphs on a 5 × 7 grid. Spaces separate points and
// vertical bars indicate pen lifts. Each token is an (x, y) coordinate.
const shapes = {
  A: '07 30 57|15 45', B: '07 00 40 51 52 43 03|43 54 56 47 07',
  C: '51 40 10 01 06 17 47 56', D: '07 00 30 51 56 37 07',
  E: '50 00 07 57|03 43', F: '50 00 07|03 43', G: '51 40 10 01 06 17 47 56 54 34',
  H: '00 07|50 57|03 53', I: '10 40|30 37|17 47', J: '20 50 56 47 17 06',
  K: '00 07|50 03 57', L: '00 07 57', M: '07 00 33 50 57', N: '07 00 57 50',
  O: '10 40 51 56 47 17 06 01 10', P: '07 00 40 51 52 43 03',
  Q: '10 40 51 56 47 17 06 01 10|34 57', R: '07 00 40 51 52 43 03|23 57',
  S: '51 40 10 01 02 13 44 55 56 47 17 06', T: '00 50|30 37',
  U: '00 06 17 47 56 50', V: '00 37 50', W: '00 17 34 47 50',
  X: '00 57|50 07', Y: '00 33 50|33 37', Z: '00 50 07 57',
  0: '10 40 51 56 47 17 06 01 10', 1: '11 30 37|17 47',
  2: '01 10 40 51 53 05 07 57', 3: '01 10 40 51 52 43 23|43 54 56 47 17 06',
  4: '40 04 54|40 47', 5: '50 00 03 43 54 56 47 17 06',
  6: '51 40 10 01 06 17 47 56 54 43 13 04', 7: '00 50 17',
  8: '10 40 51 52 43 13 02 01 10|13 04 06 17 47 56 54 43',
  9: '53 44 14 03 01 10 40 51 56 47 17 06',
  '-': '13 43', '.': '27 37', "'": '30 21', '(': '40 21 14 26 47', ')': '10 31 44 36 17',
  '/': '07 50', '&': '57 02 01 10 30 41 42 13 04 06 17 37 56', ',': '37 28'
};
const glyphs = Object.fromEntries(Object.entries(shapes).map(([char, body]) =>
  [char, body.split('|').map(stroke => stroke.split(' ').map(point => [...point].map(Number)))]));
const accents = {
  '\u0300': [[[1,-2],[3,-1]]], '\u0301': [[[3,-1],[5,-2]]],
  '\u0302': [[[1,-1],[3,-2],[5,-1]]], '\u0303': [[[1,-1],[2,-2],[4,-1],[5,-2]]],
  '\u0304': [[[1,-1.5],[5,-1.5]]], '\u0308': [[[1.3,-1.5],[1.7,-1.5]],[[4.3,-1.5],[4.7,-1.5]]],
  '\u030a': [[[3,-3],[4,-2],[3,-1],[2,-2],[3,-3]]],
  '\u030c': [[[1,-2],[3,-1],[5,-2]]], '\u0327': [[[3,7],[4,8],[2,9]]]
};

export function strokeLettering(names, height) {
  for (const name of names) {
    const text = name.toUpperCase().replaceAll('Æ','AE').replaceAll('Œ','OE').replaceAll('Ø','O')
      .replaceAll('Ł','L').replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, '-').normalize('NFD').trim();
    if (!text || text.length > 80 || !/[A-Z0-9]/.test(text)
      || ![...text].every(char => glyphs[char] || /[\s\p{M}]/u.test(char))) continue;
    const paths = [], scale = height / 7;
    let cursor = 0, last = 0, top = 0, bottom = height;
    function add(strokes, x) {
      for (const stroke of strokes) {
        paths.push(stroke.map(([px, py]) => {
          const y = py * scale;
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          return [(px + x) * scale, y];
        }));
      }
    }
    for (const char of text) {
      if (glyphs[char]) {
        last = cursor;
        add(glyphs[char], cursor);
        cursor += 6.5;
      } else if (accents[char]) {
        add(accents[char], last);
      } else if (/\s/u.test(char)) {
        cursor += 3.5;
      }
    }
    return { paths, width: (cursor - 1.5) * scale, top, bottom };
  }
  return null;
}
