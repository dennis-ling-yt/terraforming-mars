/* The clock of the service, which the times in a view come from. This phone's own clock can be minutes off. */
class ServiceClock {
  private ahead = 0;

  public now() {
    return Date.now() + this.ahead;
  }

  /* Corrects the clock with the date of an answer, which has whole seconds and took time to arrive. A small difference is none. */
  public read(date?: string | null) {
    const difference = Date.parse(date ?? '') - Date.now();
    if (Math.abs(difference) < 5000) this.ahead = 0;
    else if (Math.abs(difference - this.ahead) > 5000) this.ahead = difference;
  }
}

export const serviceClock = new ServiceClock();
