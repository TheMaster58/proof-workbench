/-
  A tiny Lean project (core Lean only, no Mathlib) for testing the exporter end to end.
  Like examples/tiny, it is deliberately imperfect: the main theorem's proof uses a
  helper and a lemma the paper does not cite, and one lemma still uses `sorry`.
-/
namespace Tiny

/-- `p` is prime: at least 2, and its only divisors are 1 and itself. -/
def IsPrime (p : Nat) : Prop := 2 ≤ p ∧ ∀ m, m ∣ p → m = 1 ∨ m = p

/-- Lemma 1: a prime is at least 2. -/
theorem two_le_of_prime {p : Nat} (hp : IsPrime p) : 2 ≤ p :=
  hp.1

/-- Lemma 2: every number divides itself. -/
theorem dvd_self (n : Nat) : n ∣ n :=
  Nat.dvd_refl n

/-- A helper the paper never mentions. -/
theorem succ_pos (n : Nat) : 0 < n + 1 :=
  Nat.succ_pos n

/-- Lemma 3: still unfinished. -/
theorem lt_succ (n : Nat) : n < n + 1 := by
  sorry

/-- Theorem 4. -/
theorem main (n : Nat) : 0 < n + 1 ∧ n < n + 1 :=
  ⟨succ_pos n, lt_succ n⟩

end Tiny
