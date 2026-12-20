// Marks a string for translation without translating it: used for text kept in
// tables that are built when the module loads, before the preferences window
// can look up its catalogue. The code that shows the text passes it to _().
export const N_ = s => s;
