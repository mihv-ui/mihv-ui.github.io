(() => {
  const audio = document.getElementById('background-music');
  const slider = document.getElementById('volume-slider');
  const volumeValue = document.getElementById('volume-value');
  const progress = document.querySelector('.song-progress');
  const progressFill = document.getElementById('song-progress-fill');
  const audioHint = document.getElementById('audio-hint');
  const waveform = document.getElementById('waveform');
  const canvases = waveform ? [{ canvas: waveform, ctx: waveform.getContext('2d') }] : [];
  const spectrum = window.spectrumData;
  const bandCount = spectrum?.bands || 48;
  const levels = (() => {
    if (!spectrum?.data) return null;
    const decoded = atob(spectrum.data);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return bytes;
  })();
  const restingLevels = new Float32Array(bandCount).fill(.2);
  if (levels && spectrum?.frames) {
    for (let band = 0; band < bandCount; band++) {
      let total = 0;
      for (let frame = 0; frame < spectrum.frames; frame++) total += levels[band * spectrum.frames + frame] / 255;
      const meanLevel = total / spectrum.frames;
      restingLevels[band] = Math.max(.18, Math.min(.38, Math.pow(meanLevel, .72) * .75));
    }
  }

  let animationFrame = 0;
  let progressFrame = 0;
  let lastFrameTime = 0;
  let playAttempt = null;
  const heights = new Float32Array(bandCount).fill(0.035);

  function resizeCanvases() {
    for (const { canvas, ctx } of canvases) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }

  function spectrumAt(band, frame) {
    if (!levels || !spectrum?.frames) return 0;
    const safeFrame = ((frame % spectrum.frames) + spectrum.frames) % spectrum.frames;
    return levels[band * spectrum.frames + safeFrame] / 255;
  }

  function drawSpectrum(timestamp = performance.now()) {
    cancelAnimationFrame(animationFrame);
    if (!canvases.length) return;

    const delta = lastFrameTime ? Math.min((timestamp - lastFrameTime) / 1000, 0.06) : 1 / 60;
    lastFrameTime = timestamp;
    const playing = !audio.paused && !audio.ended;
    const frame = (audio.currentTime || 0) * (spectrum?.frameRate || 25);
    const frameA = Math.floor(frame);
    const blend = frame - frameA;

    // Keep a soft full-width spectrum visible when autoplay is blocked or paused.
    let unsettled = false;
    for (let band = 0; band < bandCount; band++) {
      const current = spectrumAt(band, frameA) * (1 - blend) + spectrumAt(band, frameA + 1) * blend;
      const target = playing ? Math.pow(current, .92) : restingLevels[band];
      const timeConstant = target > heights[band] ? .13 : .34;
      const ease = 1 - Math.exp(-delta / timeConstant);
      heights[band] += (target - heights[band]) * ease;
      if (Math.abs(target - heights[band]) > .003) unsettled = true;
    }

    for (const { canvas, ctx } of canvases) {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) continue;

      const center = height / 2;
      const spacing = width / bandCount;
      const colors = ctx.createLinearGradient(0, 0, width, 0);
      colors.addColorStop(0, '#6874d6');
      colors.addColorStop(.38, '#7b87e2');
      colors.addColorStop(.7, '#5e69bf');
      colors.addColorStop(1, '#8490e8');

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.strokeStyle = colors;
      ctx.shadowColor = 'rgba(94, 105, 191, .18)';
      ctx.shadowBlur = 1;

      for (let band = 0; band < bandCount; band++) {
        const widthShape = .22 + .26 * Math.abs(Math.sin(band * 1.71 + .3));
        const x = (band + .5) * spacing;
        const barHeight = Math.max(1.25, heights[band] * height * .3);
        ctx.lineWidth = Math.max(1, spacing * widthShape);
        ctx.beginPath();
        ctx.moveTo(x, center - barHeight);
        ctx.lineTo(x, center + barHeight);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    }

    if (playing || unsettled) animationFrame = requestAnimationFrame(drawSpectrum);
  }

  function updateProgress() {
    const percent = Number.isFinite(audio.duration) && audio.duration > 0
      ? (audio.currentTime / audio.duration) * 100
      : 0;
    progressFill.style.width = `${percent}%`;
    progress.setAttribute('aria-valuenow', String(Math.round(percent)));
  }

  function animateProgress() {
    updateProgress();
    if (!audio.paused && !audio.ended) {
      progressFrame = requestAnimationFrame(animateProgress);
    } else {
      progressFrame = 0;
    }
  }

  async function startMusic() {
    if (!audio.paused) {
      audioHint.hidden = true;
      return;
    }
    if (playAttempt) return playAttempt;

    playAttempt = audio.play()
      .then(() => {
        audioHint.hidden = true;
        drawSpectrum();
      })
      .catch(() => {
        audioHint.hidden = false;
        drawSpectrum();
      })
      .finally(() => {
        playAttempt = null;
      });
    return playAttempt;
  }

  audio.autoplay = true;
  audio.loop = true;
  audio.muted = false;
  audio.volume = Number(slider.value) / 100;
  resizeCanvases();
  drawSpectrum();
  startMusic();
  audio.addEventListener('loadeddata', startMusic, { once: true });
  audio.addEventListener('canplay', startMusic, { once: true });
  window.addEventListener('pointerdown', startMusic, { once: true });
  window.addEventListener('keydown', startMusic, { once: true });
  window.addEventListener('resize', () => {
    resizeCanvases();
    drawSpectrum();
  });
  audio.addEventListener('loadedmetadata', updateProgress);
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('durationchange', updateProgress);
  audio.addEventListener('play', () => {
    drawSpectrum();
    if (!progressFrame) progressFrame = requestAnimationFrame(animateProgress);
  });
  audio.addEventListener('pause', () => {
    drawSpectrum();
    cancelAnimationFrame(progressFrame);
    progressFrame = 0;
    updateProgress();
  });

  slider.addEventListener('input', () => {
    audio.volume = Number(slider.value) / 100;
    volumeValue.value = `${slider.value}%`;
    volumeValue.textContent = `${slider.value}%`;
  });
})();
