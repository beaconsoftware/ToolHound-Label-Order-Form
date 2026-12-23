'use strict';

window.showToolHoundPdf = function (bytes, name) {
  // Keep the document that owns the URL alive. Navigating it to the blob
  // leaves Chrome's viewer able to display the PDF but unable to save it.
  var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  var filename = (name || 'ToolHound').replace(/[\\/\u0000-\u001f\u202a-\u202e]/g, '_').trim();
  if (!/\.pdf$/i.test(filename)) filename += '.pdf';

  var title = document.querySelector('h1');
  document.title = title.textContent = title.title = filename;
  var download = document.getElementById('pdf-download');
  download.href = url;
  download.download = filename;
  download.hidden = false;

  var status = document.querySelector('[role="status"]');
  if (navigator.pdfViewerEnabled === false) {
    status.textContent = 'This browser cannot preview PDFs. Download the file to open it.';
    return;
  }
  status.hidden = true;
  var preview = document.createElement('iframe');
  preview.title = 'PDF preview';
  preview.src = url;
  document.querySelector('main').appendChild(preview);
};
