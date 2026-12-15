/* What a failed form answer says (api.js serverErrorText), as the login,
   signup, password, profile and setup pages show it:
   - the server's first error as it is;
   - a 400 on a field the page rewords: the page's text (login: the email
     and password; Change password: the new password);
   - the same field with another status, or no error at all: the server's
     text, or "Something went wrong. Please try again." */
const { run } = require("./harness.cjs");

run({ prefix: "srverr", workoutName: "Server Error Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    const said = await page.evaluate(async () => {
        const { serverErrorText } = await import("./src/api.js");
        const answer = (status, errors) => ({ ok: false, status, data: errors ? { errors } : null });
        const login = { email: "Invalid email format.", password: "Password must be 8 to 72 characters." };
        return {
            plain: serverErrorText(answer(409, [{ field: "email", message: "Email already in use" }])),
            reworded: serverErrorText(answer(400, [{ field: "email", message: "must be a well-formed email address" }]), login),
            password: serverErrorText(answer(400, [{ field: "password", message: "size must be between 8 and 72" }]), login),
            notOurs: serverErrorText(answer(400, [{ field: "name", message: "Name is required" }]), login),
            otherStatus: serverErrorText(answer(409, [{ field: "email", message: "Email already in use" }]), login),
            nothing: serverErrorText(answer(500, null)),
            noMessage: serverErrorText(answer(400, [{ field: "x" }]))
        };
    });
    check("the server's first error as it is", said.plain === "Email already in use", said.plain);
    check("a 400 on a reworded field: the page's text",
        said.reworded === "Invalid email format." && said.password === "Password must be 8 to 72 characters.", JSON.stringify(said));
    check("…another field, or another status: the server's text",
        said.notOurs === "Name is required" && said.otherStatus === "Email already in use", JSON.stringify(said));
    check("no error to show: Something went wrong",
        said.nothing === "Something went wrong. Please try again." && said.noMessage === said.nothing, JSON.stringify(said));
});
