// حارس الإقلاع: إن تعذّر تشغيل التطبيق يظهر السبب نصاً مقروءاً بدل «جارٍ التحميل» للأبد.
(function () {
  var last = '';
  function show(why) {
    var b = document.querySelector('.boot'); if (!b) return;
    b.textContent = 'تعذّر تشغيل التطبيق. أعد تحميل الصفحة. ' + (why ? '(' + why + ')' : '');
  }
  window.addEventListener('error', function (e) { last = (e && e.message) || 'خطأ'; show(last); });
  window.addEventListener('unhandledrejection', function (e) { last = (e && e.reason && (e.reason.message || String(e.reason))) || 'خطأ'; show(last); });
  setTimeout(function () { var b = document.querySelector('.boot'); if (b) show(last || 'التحميل بطيء جداً'); }, 15000);
})();
