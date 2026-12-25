import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  permissions,
  searchTerm,
} from "../../src/app/search/policy";

test("only admin sees global directories, guests and suppliers have no server search", () => {
  for (const role of ["guest", "proveedor"] as const)
    assert.deepEqual(permissions(role), {
      admin: false,
      manager: false,
      tasks: false,
      calendar: false,
    });
  assert.deepEqual(permissions("agency"), {
    admin: false,
    manager: false,
    tasks: false,
    calendar: true,
  });
  assert.deepEqual(permissions("mantenimiento"), {
    admin: false,
    manager: false,
    tasks: true,
    calendar: false,
  });
  assert.deepEqual(permissions("gestor"), {
    admin: false,
    manager: true,
    tasks: true,
    calendar: true,
  });
  assert.deepEqual(permissions("admin"), {
    admin: true,
    manager: true,
    tasks: true,
    calendar: true,
  });
});

test("filter values cannot add predicates or wildcards", () => {
  assert.equal(searchTerm(null), "");
  assert.equal(searchTerm("x".repeat(81)), "");
  assert.equal(searchTerm(" ,%*_() "), "");
  assert.equal(searchTerm("x*,id.neq.null"), "x id neq null");
  assert.equal(normalize(" Energía "), "energia");
  assert.equal(searchTerm("Casa 4"), "Casa 4");
});
