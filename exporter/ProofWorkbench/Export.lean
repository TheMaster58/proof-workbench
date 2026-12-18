/-
  ProofWorkbench.Export: writes a `pwb-lean-export` (v1) JSON file.

  Tested on Lean v4.34.1 (see examples/tiny-lean and CI). The output format
  is `schema/lean-export.schema.json`.

  Usage, in the proof's repository:

      -- Export.lean
      import Tiny                    -- the project's root module
      import ProofWorkbench
      #pwb_export Tiny "pwb-export.json"

      $ lake env lean Export.lean

  For each declaration under the given prefix it records the kind, the
  pretty-printed statement, the constants used by the statement and by the
  proof, every axiom it depends on (transitively), whether it relies on
  `sorry`, its module and its source line range. It does not hash anything:
  `pwb build --source-root .` hashes the statement and the source lines.
-/
import Lean
import Lean.Util.CollectAxioms

open Lean Elab Command Meta

namespace ProofWorkbench

def kindOf : ConstantInfo → String
  | .thmInfo _    => "theorem"
  | .defnInfo _   => "definition"
  | .axiomInfo _  => "axiom"
  | .opaqueInfo _ => "opaque"
  | .inductInfo _ => "inductive"
  | .ctorInfo _   => "constructor"
  | .recInfo _    => "recursor"
  | .quotInfo _   => "quotient"

def namesJson (xs : Array Name) : Json :=
  Json.arr (xs.qsort (·.toString < ·.toString) |>.map (fun n => Json.str n.toString))

/-- Module that defines `n`, if it was imported. -/
def moduleOf? (env : Environment) (n : Name) : Option Name := do
  let idx ← env.getModuleIdxFor? n
  env.header.moduleNames[idx.toNat]?

def exportDecl (n : Name) (ci : ConstantInfo) : CommandElabM Json := do
  let env ← getEnv
  let statement ← liftTermElabM do
    return (← ppExpr ci.type).pretty
  let axioms ← collectAxioms n
  let typeDeps := ci.type.getUsedConstants
  -- `ConstantInfo.value?` skips theorems, so read each kind's body directly.
  let value? : Option Expr := match ci with
    | .thmInfo v    => some v.value
    | .defnInfo v   => some v.value
    | .opaqueInfo v => some v.value
    | _             => none
  let valueDeps := match value? with
    | some v => v.getUsedConstants
    | none   => #[]
  let mut fields : List (String × Json) := [
    ("name", Json.str n.toString),
    ("kind", Json.str (kindOf ci)),
    ("statement", Json.str statement),
    ("type_deps", namesJson typeDeps),
    ("value_deps", namesJson valueDeps),
    ("axioms", namesJson axioms),
    ("uses_sorry", Json.bool (axioms.contains ``sorryAx))
  ]
  if let some m := moduleOf? env n then
    fields := fields ++ [("module", Json.str m.toString)]
  if let some ranges ← findDeclarationRanges? n then
    fields := fields ++ [
      ("line_start", toJson ranges.range.pos.line),
      ("line_end", toJson ranges.range.endPos.line)
    ]
  return Json.mkObj fields

/-- Write the export for every non-internal declaration accepted by `keep`. -/
def writeExport (pfx : Name) (out : String) (keep : Environment → Name → Bool) : CommandElabM Unit := do
  let env ← getEnv
  let names := env.constants.fold (init := #[]) fun acc n _ =>
    if !n.isInternal && keep env n then acc.push n else acc
  let mut decls : Array Json := #[]
  for n in names.qsort (·.toString < ·.toString) do
    if let some ci := env.find? n then
      decls := decls.push (← exportDecl n ci)
  let doc := Json.mkObj [
    ("format", Json.str "pwb-lean-export"),
    ("version", toJson (1 : Nat)),
    ("root_module", Json.str pfx.toString),
    ("lean_version", Json.str Lean.versionString),
    ("declarations", Json.arr decls)
  ]
  IO.FS.writeFile out (doc.pretty ++ "\n")
  logInfo m!"pwb: exported {decls.size} declarations under {pfx} to {out}"

/-- `#pwb_export Prefix "out.json"` exports every declaration whose name starts with `Prefix`. -/
syntax (name := pwbExport) "#pwb_export " ident str : command

@[command_elab pwbExport] def elabPwbExport : CommandElab := fun stx => do
  let pfx := stx[1].getId
  let some out := stx[2].isStrLit? | throwError "expected an output file name"
  writeExport pfx out fun _ n => pfx.isPrefixOf n

/-- `#pwb_export_modules Prefix "out.json"` exports every declaration defined in a module
whose name starts with `Prefix`, whatever namespace the declaration itself uses. -/
syntax (name := pwbExportModules) "#pwb_export_modules " ident str : command

@[command_elab pwbExportModules] def elabPwbExportModules : CommandElab := fun stx => do
  let pfx := stx[1].getId
  let some out := stx[2].isStrLit? | throwError "expected an output file name"
  writeExport pfx out fun env n => match moduleOf? env n with
    | some m => pfx.isPrefixOf m
    | none   => false

end ProofWorkbench
