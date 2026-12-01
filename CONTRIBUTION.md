Contributing Guidelines
Welcome to the Student Task and Submission Management System project!

This document outlines the collaboration guidelines that all team members must follow when contributing to the project. These guidelines help maintain organized development, consistent coding practices, and effective teamwork.

1. Team Member Assignments
Each team member will have specific responsibilities to ensure that all parts of the system are developed efficiently.


Role	Responsibilities
Project Leader	Oversees project development, assigns tasks, and monitors progress.
Frontend Developer	Develops the user interface, dashboards, and interactive components.
Backend Developer	Develops server-side functionality, APIs, and system logic.
Database Developer	Designs and manages the database and relationships.
Tester / QA	Tests system functionality, identifies bugs, and verifies fixes.
Documentation Lead	Prepares project documentation and user guides.
Team members may have multiple responsibilities depending on the size of the development team.

2. Branch Naming Conventions
To keep the Git repository organized, all team members must follow a consistent branch naming convention.

Use the following formats:

main – Stable and final version of the project.
develop – Main development branch.
feature/feature-name – For developing new system features.
bugfix/bug-description – For fixing identified bugs.
hotfix/issue-description – For urgent fixes.
docs/documentation-name – For documentation updates.
Examples:

feature/user-authentication
feature/activity-management
feature/student-submission
feature/teacher-feedback
bugfix/login-validation
docs/project-documentation
Each developer should work on their assigned branch instead of directly modifying the main branch.

3. Commit Message Conventions
All commits must have clear and meaningful messages describing the changes made.

Use the following format:

type: short description

Commit Types:

feat – Adds a new feature.
fix – Fixes a bug or error.
docs – Updates project documentation.
style – Makes formatting or UI styling changes.
refactor – Improves code structure without changing functionality.
test – Adds or updates tests.
chore – Handles maintenance and configuration tasks.
Examples:


bash
git commit -m "feat: add student login functionality"
git commit -m "feat: implement activity management"
git commit -m "fix: resolve submission upload error"
git commit -m "docs: update project README"
git commit -m "style: improve teacher dashboard layout"
git commit -m "test: add authentication tests"
Commit messages should be concise, descriptive, and written in the present tense.

4. Pull Request and Merging Guidelines
All completed features and changes must undergo review before being merged into the main development branch.

Pull Request Process
Create a new branch based on the develop branch.
Implement the assigned feature or fix.
Test the changes and ensure that the code works correctly.
Commit and push the changes to the remote repository.
Create a Pull Request (PR) targeting the develop branch.
Provide a clear title and description explaining the changes.
Request a review from another team member.
Address any feedback or requested modifications.
Merge the Pull Request once it has been approved.
Pull Request Requirements
Every Pull Request should:

Have a descriptive title.
Explain the purpose of the changes.
Identify the features or files modified.
Include screenshots for significant UI changes when applicable.
Pass relevant tests.
Contain no unrelated changes.
Be reviewed and approved before merging.

Merging Guidelines
Never push directly to the main branch.
Only approved and tested changes may be merged.
Resolve merge conflicts before completing a merge.
Keep the develop branch updated.
Merge the completed and tested development version into main when preparing a release.
