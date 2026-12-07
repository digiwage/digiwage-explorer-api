// Child process entry point: loads exactly one compiler binary, compiles one
// standard-JSON input and exits. Running it out of process keeps the API
// worker responsive and lets the parent enforce a hard time limit by killing
// the child. No import callback is given to the compiler, so every import
// must be satisfied by the submitted sources (no file system or network).
function reply(message) {
  process.send(message, () => process.exit(0))
}

process.once('message', ({compilerPath, input}) => {
  try {
    const wrapper = require('solc/wrapper')
    const compiler = wrapper(require(compilerPath))
    // The emscripten runtime installs handlers that keep the process alive
    // or abort it on unrelated rejections; drop them.
    process.removeAllListeners('uncaughtException')
    process.removeAllListeners('unhandledRejection')
    let output = compiler.compile(JSON.stringify(input))
    reply({output})
  } catch (err) {
    reply({error: String(err && err.message || err)})
  }
})
