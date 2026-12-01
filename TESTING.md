TESTING.md
Student Task and Submission Management System – Test Results
1. Overview
This document presents the test cases and results for the Student Task and Submission Management System. Testing was conducted to verify the system's core functionalities, including user authentication, role-based access, activity management, student submissions, submission monitoring, and teacher feedback.
2. Test Results


Test Case
Feature Being Tested
Expected Result
Actual Result
Status
TC-001
User Login
User is authenticated and redirected to the appropriate dashboard.
System successfully authenticated the user and displayed the appropriate dashboard.
Pass
TC-002
Invalid Login
System denies access and displays an error message.
System rejected invalid login credentials and displayed an error message.
Pass
TC-003
Role-Based Access
Teachers and students can only access features assigned to their roles.
System correctly restricted access according to user roles.
Pass
TC-004
Create Learning Activity
Teacher can create and publish a learning activity.
System successfully saved and displayed the created activity.
Pass
TC-005
Edit Learning Activity
Teacher can modify an existing activity.
System successfully saved the changes to the activity.
Pass
TC-006
Delete Learning Activity
Teacher can delete an existing activity.
System successfully deleted the selected activity.
Pass
TC-007
View Assigned Tasks
Students can view their assigned activities and deadlines.
System successfully displayed the assigned activities and their details.
Pass
TC-008
Submit Student Activity
Students can upload and submit their completed work.
System successfully accepted and recorded the submitted activity.
Pass
TC-009
Submission Validation
System prevents incomplete submissions.
System successfully validated the submission and prevented incomplete submissions.
Pass
TC-010
Monitor Submission Status
Students can view their submission statuses.
System successfully displayed the correct submission statuses.
Pass
TC-011
View Student Submissions
Teachers can view student submissions.
System successfully displayed the students' submitted files and statuses.
Pass
TC-012
Provide Feedback
Teachers can provide feedback on submitted activities.
System successfully saved the teacher's feedback.
Pass
TC-013
View Teacher Feedback
Students can view feedback from their teachers.
System successfully displayed the feedback to the corresponding students.
Pass
TC-014
Update Submission Status
Teachers can update submission statuses.
System successfully updated the submission status.
Pass
TC-015
Logout
Users can securely end their sessions.
System successfully ended the user's session and returned to the login page.
Pass
3. Testing Summary


Test Status
Number of Test Cases
Passed
15
Failed
0
Pending
0
Total
15
4. Conclusion
Based on the conducted testing, all 15 test cases passed successfully. The system performed as expected in handling user authentication, role-based access, classroom activity management, student submissions, submission status monitoring, and teacher feedback.
The results indicate that the system's primary functionalities are working properly and that it meets the intended objectives of providing an organized and user-friendly platform for managing classroom activities and student submissions.
