// add.js — the demo project's one deliberate bug: an off-by-one error.
// The correct implementation is `return a + b;`.
function add(a, b) {
  return a + b + 1;
}

module.exports = { add };
