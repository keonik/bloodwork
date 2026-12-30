// Timed work starts only with the 1-minute load under 6 and outside :55 to :10.
import os from 'node:os';

export async function quiet() {
  for (;;) {
    const minute = new Date().getMinutes();
    if (os.loadavg()[0] < 6 && minute >= 10 && minute < 55) return Math.round(os.loadavg()[0] * 100) / 100;
    await new Promise((ok) => setTimeout(ok, 10000));
  }
}
