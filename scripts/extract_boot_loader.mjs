import fs from 'fs';

const html = fs.readFileSync('index.html', 'utf8');

// 1. Extract CSS
const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>');
if (styleStart !== -1 && styleEnd !== -1) {
  const css = html.substring(styleStart + 7, styleEnd).trim();
  fs.writeFileSync('public/boot-loader.css', css);
  console.log('Wrote public/boot-loader.css, bytes:', css.length);
}

// 2. Extract JS (from first <script> after </style> to </script> before main.tsx)
const firstScriptAfterStyle = html.indexOf('<script>', styleEnd);
const lastScriptBeforeMain = html.lastIndexOf('</script>', html.indexOf('/src/main.tsx'));

if (firstScriptAfterStyle !== -1 && lastScriptBeforeMain !== -1) {
  let jsBlock = html.substring(firstScriptAfterStyle, lastScriptBeforeMain + 9);
  // remove script tags
  let pureJs = jsBlock.replace(/<script>/g, '').replace(/<\/script>/g, '\n').trim();
  fs.writeFileSync('public/boot-loader.js', pureJs);
  console.log('Wrote public/boot-loader.js, bytes:', pureJs.length);

  // Replace style and scripts in HTML
  let newHtml = html.substring(0, styleStart) +
    '<link rel="stylesheet" href="/boot-loader.css">\n' +
    '  <script src="/boot-loader.js"></script>\n' +
    html.substring(lastScriptBeforeMain + 9);

  fs.writeFileSync('index.html', newHtml);
  console.log('Updated index.html cleanly!');
}
