export class BiologySimulation {
  protected seed: number;

  constructor(seed: number = Math.random()) {
    this.seed = seed;
  }

  /**
   * Generates a constrained random value within a range.
   * Ensures the outcome remains scientifically valid.
   */
  protected getConstrainedRandom(min: number, max: number): number {
    return min + (this.seed * (max - min));
  }
}
