// The one reader for the front matter of a card or a report. gray-matter evaluates front matter written as
// JavaScript or CoffeeScript; these files are text, so such front matter is refused with an error instead.
// Explicit options also bypass gray-matter's cache, which retains even failed parses.
const matter = require('gray-matter');

const refuse = () => { throw new Error('front matter that is code is refused'); };
const engines = Object.freeze({ javascript: refuse, coffee: refuse });

// An alias stands for all that its anchor names, so a few hundred bytes can stand for more than memory holds once
// written out. Every value and every character counts, each time it is reached.
const MAX_EXPANDED_SIZE = 1_000_000;

function refuseTooLarge(data) {
  let left = MAX_EXPANDED_SIZE;
  const walk = (value, depth) => {
    left -= typeof value === 'string' ? value.length + 1 : 1;
    if (left < 0 || depth > 100) throw new Error('front matter that is too large once its aliases are written out is refused');
    if (value === null || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      left -= key.length;
      walk(value[key], depth + 1);
    }
  };
  walk(data, 0);
}

module.exports = function readFrontMatter(text) {
  const read = matter(text, { engines: { ...engines } });
  refuseTooLarge(read.data);
  return read;
};
