// Inject Origin-Trial token meta for science.nasa.gov at document_start
(function(){
  try {
    const origin = location.origin;
    if (origin === 'https://science.nasa.gov') {
      const token = 'A529ulczjD/nUO+rcD7aIqnNmBt9aYWyIChjHAAhCvoZlkhycRBD3WVilXOPcnN+n9lzpEZ7c7pKz/sbsXNxxAkAAAB4eyJvcmlnaW4iOiJodHRwczovL3NjaWVuY2UubmFzYS5nb3Y6NDQzIiwiZmVhdHVyZSI6IkFJUHJvbXB0QVBJTXVsdGltb2RhbElucHV0IiwiZXhwaXJ5IjoxNzc0MzEwNDAwLCJpc1RoaXJkUGFydHkiOnRydWV9';
      let head = document.head || document.getElementsByTagName('head')[0];
      if (!head) { head = document.createElement('head'); (document.documentElement||document).insertBefore(head, document.body||null); }
      const meta = document.createElement('meta');
      meta.setAttribute('http-equiv','origin-trial');
      meta.setAttribute('content', token);
      head.appendChild(meta);
    }
  } catch {}
})();

