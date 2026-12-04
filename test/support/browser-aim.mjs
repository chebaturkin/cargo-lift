export async function waitForCarriage(page, target) {
  const drop = page.getByRole('button', { name: 'Сбросить посылку' });
  for (let frame = 0; frame < 280; frame++) {
    if (!(await drop.isEnabled())) {
      await page.clock.runFor(90);
    } else {
      const x = await page.locator('#shaft').evaluate(canvas => {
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
      if (x !== null && Math.abs(x - target) < 3) return drop;
      await page.clock.runFor(16);
    }
  }
  throw new Error(`Carriage did not reach ${target}`);
}
