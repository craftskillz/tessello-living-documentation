# A Project keeps one Folder grant per browser

The Host keeps a Module's storage on disk, in the Modules folder (`.tessello/data/`), but its Folder grants in the browser's IndexedDB (`tessello-folders`). Two browsers, or two Chrome profiles, opening the same Modules folder therefore share the Module's Projects but not their grants: in the second one every Project names a grant id the Host does not know, Reconnect fails with "This folder is not granted to the Module", and the only way out (remove the Project, connect its folder again) loses its favorites and label filter for both browsers and breaks it in the first.

So **a Project's id stays its identity, and its grants become a list**. The id (the first grant's, for every existing Project) keys everything kept about it (favorites, label filter, last opened Document, `sync` entry, active Project) and never changes. The Project also keeps the ids of every grant of its folder made in any browser; in a browser, the Project uses the first of them that the Host lists (`folders.list()`) as granted, else the first it lists at all (waiting for the User to allow it again). A Project none of whose grants is listed here is **elsewhere**: Reconnect asks for its folder with the Host's picker (`folders.request`, refusing a folder that overlaps another Project's, ADR 0010) and adds the new grant id to the list. The Repository grant works the same way (`mustContain` the Project folder's grant in this browser).

No browser id is needed: the grants the Host lists are this browser's. The format stays additive (`grants`, `repository.grants`); a Project without them is read as granted by its id alone.

## Considered Options

- **A browser id kept in the browser (localStorage), grants keyed by it**: rejected. The Module has no storage of its own outside the Host's, and the Host's grant list already tells which grants belong here.
- **Find the Project again by its folder's name**: rejected. Many Project folders are called `docs`; a folder's name says nothing about which one it is.
- **Replace the Project's id by the new grant**: rejected. Everything kept about it would have to move, and the first browser would lose it.

## Consequences

- Grants of the other browsers stay listed in the Project until it is removed; they cost nothing. Removing a Project releases the grants this browser holds and forgets the others.
- Nothing checks that the folder chosen on Reconnect is the same folder: a folder of another name asks the User to confirm first.
- The View must know, before the click, whether Reconnect means "allow again" (`folders.reconnect`, a grant listed here waiting for the User) or "choose the folder" (`folders.request`, elsewhere): the browser opens either prompt only while it handles the click.
