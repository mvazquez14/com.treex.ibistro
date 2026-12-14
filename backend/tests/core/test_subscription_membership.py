from app.core.nuna_auth import organization_from_claims, subscription_fields_from_claims


def test_grace_period_is_operational() -> None:
    fields = subscription_fields_from_claims(
        {
            "subscription": {
                "status": "past_due",
                "subscription_status": "grace_period",
                "grace_days_remaining": 10,
                "past_due_amount": "199.00",
                "currency": "MXN",
                "has_operational_access": True,
            }
        }
    )
    assert fields["subscription_status"] == "grace_period"
    assert fields["has_operational_access"] is True
    assert fields["has_active_plan"] is True
    assert fields["grace_days_remaining"] == 10


def test_legacy_past_due_maps_to_grace() -> None:
    fields = subscription_fields_from_claims(
        {"subscription": {"status": "past_due", "plan": "ibistro"}}
    )
    assert fields["subscription_status"] == "grace_period"
    assert fields["has_operational_access"] is True


def test_suspended_blocks_operation() -> None:
    fields = subscription_fields_from_claims(
        {
            "subscription": {
                "status": "unpaid",
                "subscription_status": "suspended",
                "has_operational_access": False,
            }
        }
    )
    assert fields["subscription_status"] == "suspended"
    assert fields["has_active_plan"] is False


def test_organization_prefers_membership_claim_over_org_flag() -> None:
    org = organization_from_claims(
        {
            "sub": "org-1",
            "email": "a@example.com",
            "organization": {
                "id": "org-1",
                "business_name": "La Mesa",
                "has_active_plan": False,
            },
            "subscription": {
                "status": "past_due",
                "subscription_status": "grace_period",
                "has_operational_access": True,
                "grace_days_remaining": 8,
                "past_due_amount": "50.00",
                "currency": "MXN",
            },
        }
    )
    assert org["has_active_plan"] is True
    assert org["subscription_status"] == "grace_period"
    assert org["grace_days_remaining"] == 8
