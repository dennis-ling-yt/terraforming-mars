/* The clock of the service, which the times in a view come from. This phone's own clock can be minutes off. */
class ServiceClock {
  private ahead = 0;
  private readonly listeners = new Set<() => void>();

  public now() {
    return Date.now() + this.ahead;
  }

  /* Corrects the clock with the date of an answer, which has whole seconds and took time to arrive. A small difference is none. */
  public read(date?: string | null) {
    const difference = Date.parse(date ?? '') - Date.now();
    const prior = this.ahead;
    if (Math.abs(difference) < 5000) this.ahead = 0;
    else if (Math.abs(difference - this.ahead) > 5000) this.ahead = difference;
    if (this.ahead !== prior) for (const listener of [...this.listeners]) listener();
  }

  /* How far this clock is ahead of the phone's own, in milliseconds. */
  public correction = () => this.ahead;

  /* Calls `listener` after each correction, until the returned function runs. */
  public subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {this.listeners.delete(listener);};
  };
}

export const serviceClock = new ServiceClock();
