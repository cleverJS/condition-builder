/**
 * Data is wrong: a filter, or a condition that from(), addCondition() or serialize() reads. What is wrong in the code
 * of a service, such as a missing option or a value given to where(), is a plain Error: its client must not get a 400 for it.
 */
export class ConditionInputError extends Error {
  public override readonly name = 'ConditionInputError'
}

/** For the checks that serve both sides. */
export type ErrorClass = new (message: string, options?: ErrorOptions) => Error
