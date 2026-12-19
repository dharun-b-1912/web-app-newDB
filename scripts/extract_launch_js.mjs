import fs from 'fs';

const content = fs.readFileSync('launch.html', 'utf8');
const scriptStart = content.lastIndexOf('<script>');
const scriptEnd = content.lastIndexOf('</script>');

if (scriptStart !== -1 && scriptEnd !== -1) {
  const js = content.substring(scriptStart + 8, scriptEnd);
  fs.writeFileSync('public/launch.js', js.trim());
  const updated = content.substring(0, scriptStart) + '<script src="/launch.js"></script>' + content.substring(scriptEnd + 9);
  fs.writeFileSync('launch.html', updated);
  fs.writeFileSync('public/launch.html', updated);
  console.log('Successfully extracted launch.js! Bytes:', js.length);
} else {
  console.error('Could not find script block');
}
