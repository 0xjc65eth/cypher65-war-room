(function () {
  function renderWorker(data) {
    var el = document.getElementById('hero-worker');
    el.textContent = data.name;
  }

  async function loadWorker() {
    const r = await authFetch('/api/worker/summary');
    renderWorker(await r.json());
    document.querySelector('#hero-worker');
    // referência por filho: prefixo do id
    document.getElementById('account-panel-body');
    return fetch(`/api/worker/detail/${id}`);
  }

  function loadEvents() {
    document.querySelector('#events-panel');
    return authFetch('/api/events');
  }

  function orphanLoader() {
    return authFetch('/api/orphan/thing');
  }

  const loadLater = async () => {
    return authFetch('/api/later');
  };
})();
