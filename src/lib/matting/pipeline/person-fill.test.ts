import { describe, expect, it } from "vitest";
import { fillPerson } from "./person-fill";

const f = (...v: number[]) => new Float32Array(v);

describe("fillPerson", () => {
  it("restores a part of the person the general model lost", () => {
    expect([...fillPerson(f(1, 1, 1, 0), f(1, 1, 1, 1))]).toEqual([1, 1, 1, 1]);
  });
  it("ignores what the person model is unsure of", () => {
    expect([...fillPerson(f(1, 1, 1, 0.25), f(1, 1, 1, 0.5))]).toEqual([1, 1, 1, 0.25]);
  });
  it("leaves another subject alone when a person is merely nearby", () => {
    expect([...fillPerson(f(1, 0, 0, 0), f(0, 1, 1, 1))]).toEqual([1, 0, 0, 0]);
  });
});
