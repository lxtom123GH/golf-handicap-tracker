# Product decisions for Alex

## Give a pending golfer a way to check again

The verified, unapproved fixture sees the instruction to contact an administrator and a Logout button. In the journey, reloading checks the current gate again. Recommend a **Check approval status** action that reuses the existing admission check and keeps the pending screen when the account still lacks approval. Confirm who should handle requests before displaying a contact address. This needs a separate auth review.

[Pending phone screen](baseline/phone-pending.jpg) · [Accessibility audit, Findings and ownership](../../../docs/reviews/task013-accessibility.md#findings-and-ownership)

## Keep password recovery on the login form

The registration card puts **Forgot password?** directly above **Create Account**, even for a golfer entering a new password. **Back to Login** already returns to the form that offers password recovery. Recommend reserving the reset link for Login and retaining that return path.

[Registration on phone](baseline/phone-register.jpg) · [Login on phone](baseline/phone-login.jpg)
