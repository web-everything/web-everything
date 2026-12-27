// The one reader for the front matter of a card or a report. gray-matter evaluates front matter written as
// JavaScript or CoffeeScript; these files are text, so such front matter is refused with an error instead.
// Explicit options also bypass gray-matter's cache, which retains even failed parses.
const matter = require('gray-matter');

const refuse = () => { throw new Error('front matter that is code is refused'); };
const engines = Object.freeze({ javascript: refuse, coffee: refuse });

module.exports = function readFrontMatter(text) { return matter(text, { engines: { ...engines } }); };
