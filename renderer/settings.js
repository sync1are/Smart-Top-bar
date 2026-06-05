const { ipcRenderer } = require('electron');

document.addEventListener('DOMContentLoaded', async () => {
  const config = await ipcRenderer.invoke('get-aria-config');
  
  document.getElementById('provider').value = config.aiProvider || 'openai';
  document.getElementById('openaiKey').value = config.openaiKey || '';
  document.getElementById('geminiKey').value = config.geminiKey || '';
  document.getElementById('nvidiaKey').value = config.nvidiaKey || '';
  document.getElementById('aiModel').value = config.aiModel || '';
  
  const widthInput = document.getElementById('barWidth');
  const widthVal   = document.getElementById('width-val');
  widthInput.value = config.barWidth || 100;
  widthVal.textContent = widthInput.value;

  widthInput.addEventListener('input', () => {
    widthVal.textContent = widthInput.value;
  });

  document.getElementById('save').addEventListener('click', () => {
    ipcRenderer.send('save-aria-config', {
      aiProvider: document.getElementById('provider').value,
      openaiKey: document.getElementById('openaiKey').value,
      geminiKey: document.getElementById('geminiKey').value,
      nvidiaKey: document.getElementById('nvidiaKey').value,
      aiModel: document.getElementById('aiModel').value,
      barWidth: parseInt(widthInput.value, 10)
    });
    window.close();
  });
});