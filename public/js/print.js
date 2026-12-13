(function () {
  document.addEventListener('DOMContentLoaded', function () {
    const printBtn = document.getElementById('printNowBtn');
    if (printBtn) {
      printBtn.addEventListener('click', function () {
        window.print();
      });
    }
  });
})();
