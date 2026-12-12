// Carregado de forma síncrona no <head>: aplica o tema antes da primeira pintura (sem script inline,
// compatível com CSP estrita). Mantém a mesma chave/cores de src/lib/theme.ts.
// "Sistema" (ou sem escolha) segue o SO; sem preferência clara, escuro (padrão do Mirante).
(function () {
  var tema = 'dark';
  try {
    var salvo = localStorage.getItem('credenciador.tema');
    if (salvo === 'light' || salvo === 'dark') tema = salvo;
    else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) tema = 'light';
  } catch (e) {
    // localStorage bloqueado: segue o tema do sistema
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) tema = 'light';
    } catch (e2) {
      // padrão escuro
    }
  }
  document.documentElement.setAttribute('data-theme', tema);
  var cor = tema === 'dark' ? '#1d1d1b' : '#f2f1ec';
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', cor);
})();
