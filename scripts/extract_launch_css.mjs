import fs from 'fs';

const html = fs.readFileSync('launch.html', 'utf8');
const styleStart = html.indexOf('<style>');
const styleEnd = html.indexOf('</style>');

if (styleStart !== -1 && styleEnd !== -1) {
  const css = html.substring(styleStart + 7, styleEnd).trim();
  fs.writeFileSync('public/launch.css', css);
  console.log('Wrote public/launch.css, bytes:', css.length);

  const updated = html.substring(0, styleStart) + '<link rel="stylesheet" href="/launch.css">' + html.substring(styleEnd + 8);
  fs.writeFileSync('launch.html', updated);
  fs.writeFileSync('public/launch.html', updated);
  console.log('Successfully updated launch.html and public/launch.html!');
}
