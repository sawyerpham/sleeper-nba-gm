/** The class that hangs an opening quote mark in the margin, so the words under it line up; "" for text that doesn't open with one. */
export const hang = (text) => (/^\s*["“‘']/.test(text || "") ? "hung" : "");
