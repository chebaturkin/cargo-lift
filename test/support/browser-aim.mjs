export async function waitForCarriage(page, target) {
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  const shaft = page.locator('#shaft');
  for (let frame = 0; frame < 280; frame++) {
    const x = await shaft.evaluate(canvas => {
      if (document.querySelector('#drop').disabled) return false;
      const row = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height * .182), canvas.width, 1).data;
      let first = -1;
      let last = -1;
      for (let index = 0; index < canvas.width; index++) {
        if (row[index * 4] !== 223 || row[index * 4 + 1] !== 180 || row[index * 4 + 2] !== 97) continue;
        if (first === -1) first = index;
        last = index;
      }
      return first === -1 ? null : (first + last) / 2 * 384 / canvas.width - 192;
    });
    if (typeof x === 'number' && Math.abs(x - target) < 3) return drop;
    await page.clock.runFor(x === false ? 210 : 16);
  }
  throw new Error(`Carriage did not reach ${target}`);
}

export async function dropAt(page, target) {
  await page.evaluate(target => {
    const canvas = document.querySelector('#shaft');
    const context = canvas.getContext('2d');
    const drop = document.querySelector('#drop');
    window.carriageTestDrop = null;
    function frame() {
      if (!drop.disabled) {
        const row = context.getImageData(0, Math.floor(canvas.height * .182), canvas.width, 1).data;
        let first = -1;
        let last = -1;
        for (let x = 0; x < canvas.width; x++) {
          if (row[x * 4] !== 223 || row[x * 4 + 1] !== 180 || row[x * 4 + 2] !== 97) continue;
          if (first === -1) first = x;
          last = x;
        }
        const position = (first + last) / 2 * 384 / canvas.width - 192;
        if (first !== -1 && Math.abs(position - target) < 3) {
          window.carriageTestDrop = {
            instruction: document.querySelector('#instruction').textContent,
            cue: document.querySelector('#aim-cue').textContent
          };
          drop.click();
          return;
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }, target);
  for (let part = 0; part < 40; part++) {
    await page.clock.runFor(250);
    const snapshot = await page.evaluate(() => window.carriageTestDrop);
    if (snapshot) return snapshot;
  }
  throw new Error(`The visible carriage did not reach ${target}`);
}
