// Apparition Studios: drag the squeegee to print three colors, one screen at a time. The last screen prints your text.
const $ = s => document.querySelector(s);                              // short way to grab one element
const sq = $('#squeegee'), hint = $('#hint'), label = $('#pass-label'), auto = $('#auto'), name = $('#name'), print = $('#print'); // the parts we use
const rects = ['#r1', '#r2', '#r3'].map(s => $(s));                    // how much of each color is printed
const inks = ['blue', 'orange', 'black'];                              // the three inks, in order
const calm = matchMedia('(prefers-reduced-motion: reduce)');           // did the visitor ask for less motion?
let pass = 0;                                                          // which screen is on the press (3 means done)

function show() {                                                      // update the labels for the current pass
  if (pass < 3) {                                                      // still printing
    label.textContent = `Pass ${pass + 1} of 3: ${inks[pass]}`;        // which screen
    hint.textContent = ['Drag the squeegee across to print the first color.', 'Blue is down. Pull the orange screen.', 'Last one: black prints your words.'][pass]; // what to do
    auto.textContent = 'Pull it for me';                               // the helper
  } else {                                                             // all three are down
    label.textContent = 'Printed';                                     // done
    hint.textContent = `That’s a 3-color print with “${print.textContent}” on it. Want one? Get a quote below.`; // the payoff
    auto.textContent = 'Print another';                                // helper becomes a reset
  }
  sq.disabled = pass >= 3;                                             // no squeegee once it's printed
}
function pull(v) {                                                     // the squeegee is at v (0 to 100)
  if (pass >= 3) return;                                               // nothing left to print
  rects[pass].setAttribute('width', v * 4);                            // ink follows the squeegee across the 400-wide shirt
  sq.setAttribute('aria-valuetext', `${v}% of the ${inks[pass]} pass`); // screen readers hear how far
  if (v >= 100) { pass++; sq.value = 0; show(); }                      // a full pull locks that color and loads the next screen
}
sq.addEventListener('input', () => pull(+sq.value));                   // dragging, arrow keys or screen-reader swipes
auto.addEventListener('click', async () => {                           // the helper button
  if (pass >= 3) { pass = 0; rects.forEach(r => r.setAttribute('width', 0)); sq.value = 0; return show(); } // start over with a blank shirt
  while (pass < 3) {                                                   // pull every screen that's left
    if (calm.matches) { pull(100); continue; }                         // less motion: each color lands at once
    for (let v = +sq.value; v <= 100; v += 4) { sq.value = v; pull(v); await new Promise(r => setTimeout(r, 18)); } // a quick sweep
  }
});
name.addEventListener('input', () => { print.textContent = (name.value.trim() || 'YOUR NAME').toUpperCase(); if (pass >= 3) show(); }); // their words go on the shirt as they type
$('#quote-form').addEventListener('submit', e => {                     // build the quote email
  e.preventDefault();                                                  // stay on the page
  const f = e.target, body = `What: ${f.what.value}\nHow many: ${f.qty.value || 'not sure yet'}\n\n${f.idea.value}`; // the message
  location.href = `mailto:matt@matttruiano.com?subject=${encodeURIComponent('Apparition Studios quote')}&body=${encodeURIComponent(body)}`; // opens their email app; nothing is sent until they press send
});
show();                                                                // start on pass 1
