
console.log("🔥 PROFILE.JS IS RUNNING!");

document.addEventListener('DOMContentLoaded', async () => {
    const profileForm = document.getElementById('settings-form');

    if (!profileForm) {
        console.error('Profile form not found!');
        return;
    }

    try {
        const response = await fetch('../controllers/UserController.php');

        const data = await response.json();

        console.log('Profile API response:', data);

        if (!response.ok || !data.success) {
            console.error('Profile loading failed:', data.message);
            return;
        }

        const user = data.user;

        // Handle university field according to account type
        const universityField = profileForm.elements.namedItem('university');

        if (universityField) {
            const universityLabel = universityField.closest('label');

            if (user.registration_type === 'normal') {

            // Hide university information for normal accounts
            if (universityLabel) {
                universityLabel.hidden = true;
            }

            } else {

            // Show university field for university accounts
                if (universityLabel) {
                    universityLabel.hidden = false;
                }

                const savedUniversity = user.university;

                if (savedUniversity) {

                    // Check whether the university already exists
                    const universityExists = Array.from(
                        universityField.options
                    ).some(option => option.value === savedUniversity);

                    // Add unsupported university if necessary
                    if (!universityExists) {
                        const option = document.createElement('option');
                        option.value = savedUniversity;
                        option.textContent = savedUniversity;
                        universityField.appendChild(option);
                    }

                    // Restore saved university
                    universityField.value = savedUniversity;
                }
            }
        }

        // Display the correct registration type

        const fields = {
            first_name: user.first_name,
            last_name: user.last_name,
            username: user.username,
            email: user.email
        };

        Object.entries(fields).forEach(([name, value]) => {
            const field = profileForm.elements.namedItem(name);

            if (field && value !== null) {
                field.value = value;
            }
        });

        // Restore university selection
        const universityField = profileForm.elements.namedItem('university');

        if (universityField && user.university) {
            universityField.value = user.university;
        }

        console.log('✅ Profile fields populated successfully!');

    } catch (error) {
        console.error('Error loading profile:', error);
    }

    // Save profile changes
    profileForm.addEventListener('submit', async (event) => {
        event.preventDefault();

        const formData = new FormData(profileForm);

        try {
            const response = await fetch('../controllers/UserController.php', {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            console.log('Profile update response:', data);

            if (!response.ok || !data.success) {
                alert(data.message || 'Profile update failed.');
                return;
            }

            alert(data.message);

        } catch (error) {
            console.error('Error updating profile:', error);
            alert('A server error occurred while updating your profile.');
        }
    });

});
