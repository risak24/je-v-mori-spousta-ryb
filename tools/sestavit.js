// Vloží data.js a calc.js do jednoho souboru partneri.html, který jde otevřít nebo poslat samostatně.
const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src');
const html = fs.readFileSync(path.join(src, 'index.html'), 'utf8')
  .replace(/<script src="([\w.]+)"><\/script>/g, (_, f) => '<script>\n' + fs.readFileSync(path.join(src, f), 'utf8') + '</script>');
fs.writeFileSync(path.join(__dirname, '..', 'partneri.html'), html);
console.log('partneri.html', html.length);
