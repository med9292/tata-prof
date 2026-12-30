(() => {
  const button = document.getElementById('dictate');
  const status = document.getElementById('dictateStatus');
  const topic = document.getElementById('topic');
  if (!button || !status || !topic) return;

  let recorder = null;
  let stream = null;
  let chunks = [];
  let stopTimer = null;

  const setStatus = text => { status.textContent = text; };
  const stopTracks = () => {
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  };

  async function transcribe(blob) {
    if (!blob.size) {
      setStatus('Aucun son enregistré. Réessaie.');
      return;
    }
    setStatus('Transcription Deepgram en cours…');
    const { data } = await db.auth.getSession();
    if (!data.session) throw new Error('auth');
    const response = await fetch('/api/deepgram-transcribe', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${data.session.access_token}`,
        'Content-Type': blob.type || 'audio/webm'
      },
      body: blob
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'deepgram');
    const text = String(result.text || '').trim();
    if (!text) {
      setStatus('Je n’ai pas reconnu de parole. Réessaie plus près du micro.');
      return;
    }
    topic.value = text;
    updateCourseInputs();
    setStatus('Sujet dicté. Tu peux lancer la révision.');
  }

  button.addEventListener('click', async () => {
    if (recorder?.state === 'recording') {
      button.textContent = 'Transcription…';
      recorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setStatus('La dictée audio n’est pas prise en charge par ce navigateur.');
      return;
    }
    button.disabled = true;
    setStatus('Autorise le micro pour dicter un sujet.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunks = [];
      recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
      recorder.onerror = () => {
        stopTracks();
        recorder = null;
        button.disabled = false;
        button.textContent = 'Dicter un thème (Deepgram)';
        setStatus('Enregistrement impossible. Réessaie.');
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
        recorder = null;
        chunks = [];
        stopTracks();
        try {
          await transcribe(blob);
        } catch (error) {
          const code = String(error?.message || 'deepgram');
          setStatus(code === 'auth' ? 'Reconnecte-toi pour utiliser la dictée.' : code === 'quota' ? 'Limite quotidienne atteinte. Réessaie demain.' : code === 'config' ? 'Deepgram n’est pas configuré sur cet aperçu.' : 'Transcription indisponible. Vérifie la configuration Deepgram et réessaie.');
        } finally {
          button.disabled = false;
          button.textContent = 'Dicter un thème (Deepgram)';
        }
      };
      recorder.start();
      button.disabled = false;
      button.textContent = 'Terminer la dictée';
      setStatus('Écoute… dicte un thème en français.');
      stopTimer = setTimeout(() => {
        if (recorder?.state === 'recording') {
          button.textContent = 'Transcription…';
          recorder.stop();
        }
      }, 15000);
    } catch (error) {
      stopTracks();
      recorder = null;
      button.disabled = false;
      button.textContent = 'Dicter un thème (Deepgram)';
      setStatus(error?.name === 'NotAllowedError' ? 'Micro refusé. Autorise son accès pour dicter.' : 'Impossible d’ouvrir le micro. Réessaie.');
    }
  });
})();
