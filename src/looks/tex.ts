// Round 1 of v0.5 step 7 only: the two looks for LaTeX kept in a line of text,
// ?tex=a (the default) and ?tex=b, until Ryan picks one.
document.documentElement.dataset.texLook = new URLSearchParams(location.search).get('tex') === 'b' ? 'b' : 'a';
