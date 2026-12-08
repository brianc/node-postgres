# pg-protocol

Low level postgres wire protocol parser and serializer written in Typescript. Used by node-postgres. Needs more documentation. :smile:

`serialize.startup(parameters)` requires string parameter values and rejects embedded NUL bytes in both parameter names and values. Invalid parameters throw before a startup message is written, without affecting subsequent messages.
